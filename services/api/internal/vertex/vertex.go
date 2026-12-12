// Package vertex holds what the Vertex AI clients share.
package vertex

// DefaultModel is the Gemini model used when none is configured.
const DefaultModel = "gemini-3.8-flash"

// Host is the Vertex AI API host for a location. The global endpoint has no
// location prefix; every other location uses LOCATION-aiplatform.
func Host(location string) string {
	if location == "global" {
		return "https://aiplatform.googleapis.com"
	}
	return "https://" + location + "-aiplatform.googleapis.com"
}

// LowThinking keeps thinking tokens (billed as output) small.
var LowThinking = map[string]any{"thinkingLevel": "LOW"}
