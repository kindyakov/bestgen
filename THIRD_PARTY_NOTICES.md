# Third-party notices and release checks

The [MPL 2.0 grant](LICENSE) covers original Bestgen code. Dependencies, vendored files, datasets and bundled executables retain their own terms. This index identifies review points and does not replace the license files shipped with a release.

- Preserve the [HTML video template license](apps/server/src/features/projects/project-templates/html-video-LICENSE.txt) (Apache 2.0) with the templates.
- Review [HyperFrames](packages/hyperframes/package.json) 0.10.42 and [WorkerDeck](packages/workerdeck/package.json) 4.8.0 with the [local patch list](package.json). Retain upstream notices and identify modifications where required.
- Record the actual FFmpeg and FFprobe builds included in the Windows runtime. Capture the build configuration and license output and check [FFmpeg distribution terms](https://ffmpeg.org/legal.html). Provide corresponding source as required by the selected build.
- Check the bundled Bun runtime and browser against their exact distributions. Include their license and attribution files in the downloadable runtime.

Before publishing a binary, compare the extracted archive with [bun.lock](bun.lock) and the runtime inventory. Include required notices, the project license and a link to the matching source revision. Recheck when updating dependencies.
