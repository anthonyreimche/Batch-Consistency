# Batch Consistency

Evens out exposure and white balance across a set of photos: an event shot as the light changed, a series from one sitting, or a time-lapse that flickers. It sets each photo's own Exposure, Temp and Tint, so every change is an ordinary edit you can see, adjust and undo.

## Using it

Select the photos in the Library and open the **Batch Consistency** panel.

- **Reference** matches every selected photo to one of them: the active photo when it's selected, else the first selected. Ctrl+click makes each photo it adds the active one, so Ctrl+click the photo that looks right last, or click it first and Shift+click to the end of a run. The **Reference** line names the photo before you press **Match**. To match to the photo you selected first instead, set **Reference photo** to "The photo selected first" in Preferences ▸ Extensions ▸ Batch Consistency.
- **Sequence** evens out a time-lapse or a long burst against itself. The frames are put in capture order, and each is matched to the average of the frames around it. Flicker goes, and a slow change of the light, such as a sunset, stays. **Smoothing** sets how many frames each one is averaged over. The first and last frames keep their own look. Each press smooths the frames as they look then, so pressing **Smooth** again evens them out a little further, by less each time, until no frame would move by more than a fiftieth of a stop and the summary says the sequence is already even.
- **Exposure** matches brightness with the Exposure slider. **White balance** matches the colour cast with Temp and Tint. Turn either off to leave that slider alone. With both off there is nothing to match, and the button says to turn one on.

For a time-lapse whose look should change on purpose, such as a sunset graded warmer as it goes, edit a few keyframes and blend them with the **Keyframes** extension first, then smooth the result here.

Each changed photo gets one undoable step in Batch Consistency's own local history: "Match exposure and colour", or "Match exposure" or "Match colour" with one toggle off, and the same with "Smooth" for a sequence. **Stop** cancels a run and changes nothing.

## How photos are matched

Each photo is rendered as it shows on screen, with all its edits and extensions, and measured:

- **Brightness** is the log average of its luminance, so a few bright highlights don't outweigh the scene.
- **Colour cast** is the balance of red, green and blue over its mid-tones. Clipped highlights and near-black shadows are left out.

The extension moves Exposure, Temp and Tint, renders the photo again, and repeats until it reads within a fiftieth of a stop and about 1 % in colour of its target. That is usually two to four renders. Because it measures the finished picture, a photo with more contrast or a different look is matched on how it looks, not on its sliders.

Matching the colour cast assumes the photos show similar scenes. A photo filled with one strong colour, such as a red wall, reads as a cast and is pulled away from it. Leave **White balance** off for photos like that.

A photo that would need a slider past its end is set to the end and counted in the summary. A photo that can't be rendered is listed by name and left unchanged.

## Languages

From 1.1.0, on Safelight 3.2.11 or newer, the panel, its summaries and Preferences ▸ Batch Consistency follow Safelight's language: English, French, German, Simplified Chinese and Traditional Chinese. The translations are in `locales/`, keyed by the English text; `locales/en.json` holds only the English plural forms. Undo's step names stay in English, because they are saved with the edit.

## Install and develop

```bash
npm install
npm run check    # typecheck, build, then test
```

Needs Safelight 3.2.9 (`api.library.captureTimeMs` puts a sequence in capture order and `api.develop.whiteBalance` is the model Temp and Tint are solved through; `api.catalog.getLook` and `applyParamPatches` came in 3.2.8, `api.develop.renderPhotoFloatFrame` in 3.1.0). Install **Developer Tools** from the Extensions store to load it from this folder; Safelight reads `dist/index.js`.

GPL-3.0-or-later.
