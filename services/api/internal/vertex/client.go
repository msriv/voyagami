package vertex

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"

	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"
)

// maxOutput stops an answer that never ends. The longest real one, a few
// stories or a booking, is a quarter of it.
const maxOutput = 8192

// ErrBlocked means Gemini's own safety filter refused the input or its answer.
var ErrBlocked = errors.New("vertex: blocked by the model's safety filter")

// Client calls Gemini on Vertex AI, signed in as the service (no key).
//
// shortcut: internal/ask and internal/importer still carry their own copy of
// this call; move them here the next time either changes.
type Client struct {
	Project  string
	Location string
	// Model is DefaultModel when empty.
	Model string
	// MaxOutput is how many tokens an answer may have, thinking included; 8192 when zero.
	MaxOutput int
	// BaseURL and Tokens are for tests.
	BaseURL string
	Tokens  oauth2.TokenSource
	HTTP    *http.Client
}

// Usage is what a call cost in tokens. Output includes thinking.
type Usage struct{ Input, Output int }

// Text is a text part and JPEG an inline picture part of a request.
func Text(s string) any { return map[string]any{"text": s} }

// JPEG is an inline picture.
func JPEG(b []byte) any {
	return map[string]any{"inlineData": map[string]any{"mimeType": "image/jpeg", "data": b}}
}

// JSON sends the parts and decodes the model's JSON answer into out.
func (c *Client) JSON(ctx context.Context, system string, parts []any, schema, out any) (Usage, error) {
	body, err := json.Marshal(map[string]any{
		"systemInstruction": map[string]any{"parts": []any{Text(system)}},
		"contents":          []any{map[string]any{"role": "user", "parts": parts}},
		"generationConfig": map[string]any{
			"responseMimeType": "application/json", "responseSchema": schema, "thinkingConfig": LowThinking,
			"maxOutputTokens": cmp.Or(c.MaxOutput, maxOutput),
		},
	})
	if err != nil {
		return Usage{}, err
	}
	model, base := c.Model, c.BaseURL
	if model == "" {
		model = DefaultModel
	}
	if base == "" {
		base = Host(c.Location)
	}
	url := fmt.Sprintf("%s/v1/projects/%s/locations/%s/publishers/google/models/%s:generateContent", base, c.Project, c.Location, model)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return Usage{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	ts := c.Tokens
	if ts == nil {
		if ts, err = google.DefaultTokenSource(ctx, "https://www.googleapis.com/auth/cloud-platform"); err != nil {
			return Usage{}, fmt.Errorf("vertex: find credentials: %w", err)
		}
	}
	tok, err := ts.Token()
	if err != nil {
		return Usage{}, fmt.Errorf("vertex: get token: %w", err)
	}
	tok.SetAuthHeader(req)
	client := c.HTTP
	if client == nil {
		client = &http.Client{Timeout: 20 * time.Second}
	}
	resp, err := client.Do(req)
	if err != nil {
		return Usage{}, fmt.Errorf("vertex: call model: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return Usage{}, err
	}
	if resp.StatusCode != http.StatusOK {
		// The body can echo the request, so only the status goes into the error.
		return Usage{}, fmt.Errorf("vertex: model answered HTTP %d", resp.StatusCode)
	}
	var ans struct {
		PromptFeedback struct {
			BlockReason string `json:"blockReason"`
		} `json:"promptFeedback"`
		Candidates []struct {
			FinishReason string `json:"finishReason"`
			Content      struct {
				Parts []struct {
					Text string `json:"text"`
				} `json:"parts"`
			} `json:"content"`
		} `json:"candidates"`
		UsageMetadata struct {
			Prompt    int `json:"promptTokenCount"`
			Candidate int `json:"candidatesTokenCount"`
			Thoughts  int `json:"thoughtsTokenCount"`
		} `json:"usageMetadata"`
	}
	if err := json.Unmarshal(data, &ans); err != nil {
		return Usage{}, fmt.Errorf("vertex: read model answer: %w", err)
	}
	u := Usage{Input: ans.UsageMetadata.Prompt, Output: ans.UsageMetadata.Candidate + ans.UsageMetadata.Thoughts}
	if ans.PromptFeedback.BlockReason != "" {
		return u, ErrBlocked
	}
	if len(ans.Candidates) == 0 {
		return u, errors.New("vertex: the model gave no answer")
	}
	switch first := ans.Candidates[0]; first.FinishReason {
	case "SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY", "IMAGE_PROHIBITED_CONTENT":
		return u, ErrBlocked
	case "", "STOP":
		var text bytes.Buffer
		for _, p := range first.Content.Parts {
			text.WriteString(p.Text)
		}
		if err := json.Unmarshal(text.Bytes(), out); err != nil {
			return u, fmt.Errorf("vertex: model answer was not the expected JSON: %w", err)
		}
		return u, nil
	default:
		return u, fmt.Errorf("vertex: the model stopped early (%s)", first.FinishReason)
	}
}
