# eXcise video + tweet combiner: design

Status: written by Claude on 2026-12-22 while the user was away ("just keep working without me"). Every choice here is a **call** the user can overrule.

## Why

A clip without its post often makes no sense. Friends without X should get one file with both.

## What it does

- Posts with a video or GIF get **Save video with post** at the top of the save menu.
- The result is one MP4: the post as in the picture cards, with the video playing where its still would be. Original sound.
- 720 pixels wide, at most 1920 high. Named `handle-postid-post.mp4`.
- The toolbar button shows the progress in percent.

## How

1. Load the MP4 version whose short side is at most 720 pixels.
2. `mp4.js` reads its tracks. Firefox's `VideoDecoder` turns the pictures into frames.
3. Each frame is drawn into the card and encoded as H.264 with `VideoEncoder`.
4. `mp4.js` writes the new file, with the original sound copied unchanged. Firefox can't encode AAC, and copying loses nothing.

## What we measured (2026-12-22)

- In this Firefox `VideoEncoder` supports H.264 and `AudioEncoder` does not support AAC. `MediaRecorder` only makes WebM, which many chat apps won't play.
- Three X files checked: not fragmented, H.264 with reordered frames, AAC sound, and an edit list that skips the start of each track. Ignoring that list would shift sound against picture.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | WebCodecs plus a small MP4 reader and writer | About 200 lines of our own. |
| B | ffmpeg.wasm, the old plan | About 30 MB, slower, a dependency. |
| C | MediaRecorder | Real-time only, and WebM. |

## Since 2026-12-24: a picture and a video

The user: "if the quote retweet includes its own images etc... should probably just save the quote retweet separately and the video separately with some way to know that the two are connected via context clues". So no post is shown in front of a video any more:

- Text and one video that can all be read on one phone screen: one MP4, as before.
- Photos of its own, several videos, or too much text: `handle-postid 1 post.jpg`, then `handle-postid 2 video.mp4` and so on. The picture has the video's still with a play mark and its length. The video has its own author and text above it, and "quoted by @handle" below if it comes from the quoted post.
- A still that is black or empty is replaced by the first moment of the video that shows something.
- If one file fails, the others stay, and the save menu offers "Try again: only the video".

## Not included

- Threads above a video, several videos in one file.
