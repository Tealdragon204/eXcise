# eXcise video and GIF saver: design

Status: written by Claude on 2026-12-22 while the user was away ("just keep working without me"). Every choice here is a **call** the user can overrule.

## Why

The user shares clips with friends who don't have X. Those friends need a file that plays anywhere.

## What we measured on live X (2026-12-22)

- Feed data holds direct MP4 links in `legacy.extended_entities.media[].video_info.variants`, usually 2-3 qualities. 16 of 16 sampled had one.
- X's "GIFs" (`animated_gif`) are silent MP4s with one quality and bitrate 0.
- The links pointed at `fred-x.global.ssl.fastly.net`, not `video.twimg.com`, so the server name can't be relied on.

## What it does

- Posts with a video or GIF get a save button in the row with reply, repost and like.
- Clicking it lists each quality with its largest possible size, because chat apps limit file size. With a single choice it saves at once.
- X's GIFs can also be saved as real `.gif` files, because some chats only loop those: at most 480 pixels and about 15 pictures a second, and still several times larger than the MP4.
- A quoted post's video can be saved too.
- Files go to the Downloads folder as `handle-postid.mp4`, with `-2`, `-3` added when a post has several.
- Firefox shows the progress in its own downloads list. If the server refuses a size, the others are tried; if none works, eXcise says so.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Note the links while reading the feed; Firefox downloads the file. | Needs the `downloads` permission. |
| B | Ask X for the post again on click, as the old code did. | Extra requests, and an ID that X changes. |
| C | ffmpeg.wasm for everything, as the old plan said. | About 30 MB for a file that is already an MP4. |

## Not included

- Joining a video with its tweet: that is the combiner, later on the user's list.
- Live streams: X has no MP4 of them.
