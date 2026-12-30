# Iron Coach

A practice page for irons. It records shots from a Garmin R10 over Web Bluetooth, films each swing with a webcam and replays it in slow motion. It runs in Edge or Chrome on Windows. Shots and videos stay on the PC.

To let the browser remember the R10, set `edge://flags/#enable-web-bluetooth-new-permissions-backend` to Enabled.

The R10 protocol code is ported from [tenover](https://github.com/divotmaker/10over) by Eric Thill, used under the MIT License (full text at the top of `index.html`). Not affiliated with or endorsed by Garmin.

## Test version

`next/` holds version 0.11, built around five throw-the-club drills. Each drill has a moving demo, and every swing is checked against its drill from the webcam video and the R10. A second camera behind the hands is optional. Body tracking runs in the browser with MediaPipe Pose (Apache 2.0), and no video leaves the PC.
