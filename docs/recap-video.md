# Recap video

`POST /v1/trips/{tripId}/recap/video` queues a render of the trip's recap as a 9:16 MP4 (VOY-42). `GET` on the same path returns the latest job for polling.

## Plan rules

Decided on the server when the job is made, through the entitlements service (`Recap`):

- Free: at most 30 seconds, with the Voyagami watermark.
- Plus, a Trip Pass, or Plus held by anyone in the crew: full length, no watermark.

Only owners and editors can start a render. Any member can read the job. A second request while a job is queued or rendering returns that job.

## Lifecycle

States: `queued`, `rendering`, `ready`, `failed`. `progress` is 0 to 100.

Making a request sets `POST /v1/jobs/recap-videos` going (bearer `JOBS_SECRET`, like the other jobs): the API calls itself and does not wait. Pressing the button again also restarts a job that got stuck. Each run claims up to 3 jobs and renders them (`internal/recapvideo`):

- Hard time limit of 10 minutes per attempt.
- 3 attempts. A failed attempt goes back to the queue; the third failure ends the job as `failed` with a plain-English message.
- A job stuck in `rendering` for more than twice the time limit (the process died) is taken again.
- When a video is ready, the requester gets a push: "Your trip video is ready".
- Each attempt logs its job id, attempt number and wall time. That is the cost proxy until real render costs are known. No trip content is logged.

`url` on a ready job is a short-lived link made by the renderer's `URL` method.

## The video

`Film` (`film.go`) makes a 720 by 1280 MP4 with ffmpeg, which the API image carries. `scenes.go` decides what is in it, three seconds each:

1. A cover with the trip's name and dates.
2. Each day in order: the crew's journal photos and words, or, for a day without any, its places with their open photos and the credit their licence asks for.
3. The trip in numbers, and a goodbye.

When it does not all fit in 30 seconds on Free, the days are thinned out evenly. Full length stops at 60 scenes, three minutes. Private journal pages stay out, even the requester's own, because the video is made to be shared. The file is kept under `trips/{tripId}/recap/`, so deleting the trip deletes it.

## What is not built

- Music. It needs a royalty-cleared library, which is a licensing decision for Mihir. The video is silent.
- Hindi and other scripts the two fonts do not have; they show as boxes.
- A page to share the video by link.
