# Lesson video streaming

Uploaded lesson videos play as HLS, in the quality each learner's connection allows. Until
the streaming copy is ready, learners get the original upload as before, so nothing waits
on the worker.

## How it works

1. An instructor uploads a video (`VideoUploader`), which sets the lesson's `video_key`.
2. `LessonsService` queues a `transcode_lesson` job on the `transcoding` queue and sets
   `transcode_status` to `queued`. Changing the video clears the old copy's columns and
   queues the new file. The job id comes from the lesson and the file, so the same upload is
   never queued twice.
3. `TranscodingProcessor` (one at a time per worker) downloads the original from private
   storage, runs one ffmpeg pass (`video-transcoder.ts`) and uploads the result under
   `hls/<lessonId>/<jobId>/`:
   - `master.m3u8` and a variant per quality, `v0/index.m3u8`, `v1/index.m3u8` …
   - 6-second segments `seg_000.ts` …
   - `poster.jpg`, a frame from early in the video
   Qualities are 240p, 360p, 480p and 720p, never above the source. Rotated phone videos
   are handled. It then sets `hls_key`, `poster_key`, `transcoded_from`, `duration_s` and
   `transcode_status = ready`, and deletes the copy made from the lesson's previous video.
   A job whose lesson got another video meanwhile drops its own upload.
4. After three failed tries the lesson reads `failed` with the reason in
   `transcode_error`; learners keep the original, and the instructor sees a note in the
   lesson editor.

## Playback

`GET /api/courses/lessons/:id/video-url` checks that the person may watch, as before. For a
ready video it answers `format: "hls"`, a `poster` link and a `url` such as
`/content/hls/<lessonId>/<token>/master.m3u8` (a path on the API; clients add the API's
base address). The token is an HMAC of the lesson, the person and an expiry six hours
ahead (`PLAYBACK_TOKEN_SECRET`, falling back to `JWT_SECRET`).

The two `/content/hls` routes check only the token, so Safari, hls.js and the phone app's
web view can fetch them without cookies. The variant route signs each segment as a
storage link that expires with the token, and drops any line the transcoder didn't write.

- **Web:** Safari plays HLS itself; other browsers load `hls.js` on demand (`lib/hls.ts`),
  starting at the lowest quality and stepping up.
- **Phone:** the lesson player's web view plays the playlist directly.

## Setting it up

- The API image installs ffmpeg. Elsewhere, install it or set `FFMPEG_PATH` and
  `FFPROBE_PATH`.
- Set `PLAYBACK_TOKEN_SECRET` to its own random value.
- `TRANSCODING_ENABLED=false` turns the worker's queueing off; lessons then serve the
  original only.
- hls.js fetches segments from storage with `fetch`, so the private R2 bucket needs a CORS
  rule that allows `GET` and `HEAD` from the web app's origin. Without it, Safari and the
  phone still play, but other browsers can't play the streaming copy.

  ```json
  [{ "AllowedOrigins": ["https://axumia.example"], "AllowedMethods": ["GET", "HEAD"],
     "AllowedHeaders": ["Range"], "MaxAgeSeconds": 3600 }]
  ```

## Not done yet

- Existing uploads are not queued by themselves. An instructor can upload again, or an
  operator can queue every lesson with a `video_key` and no `hls_key`.
- No encryption of segments (AES-128 or DRM); the signed links and their expiry are the
  protection, the same as for the original file.
