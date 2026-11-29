# Figmark scanner

Object detection for sale photos: a photo in, the things in it out, as boxes.
Figmark's API sends each lead photo here and adds the boxes to what its other
readers found (`api/src/scanner.ts`); Figmark's own rules then decide whether
the photo is one item, copies of one, or different items (`shared/photo-scan.ts`).

It runs **YOLO11s** (Ultralytics, COCO-trained) with ONNX Runtime on CPU, over
the whole photo and 2x2 / 3x3 overlapping tiles so small things on a shelf are
found one by one.

## Licence

This service - and only this service - is licensed **AGPL-3.0-only** (see
`LICENSE`), because YOLO11 and its weights are AGPL-3.0. It is a separate
program: Figmark talks to it over HTTP and contains none of its code.

AGPL section 13: everyone who uses this service over a network must be offered
its source. Before the service is used by real users:

1. Publish this folder as a public repository.
2. Set `SCANNER_SOURCE_URL` to that repository; `GET /source` returns it.
3. Keep the published copy in step with what is deployed, including any changes.

(This is the approach, not legal advice - have it checked before launch.)

## API

| | |
|---|---|
| `POST /detect` | Body: the photo's bytes. Returns `{"model", "boxes": [{"box": [x, y, w, h], "label", "score"}]}`, boxes normalised 0..1. |
| `GET /health` | `{"ok": true, "model": "yolo11s"}` |
| `GET /source` | Licence and where the source is published. |

Set `SCANNER_TOKEN` to require `Authorization: Bearer <token>` on `/detect`.

## Run

```bash
docker build -t figmark-scanner scanner/      # exports YOLO11s to ONNX in a build stage
docker run -p 8080:8080 -e SCANNER_TOKEN=... -e SCANNER_SOURCE_URL=... figmark-scanner
```

Any container host works (Azure Container Apps, App Service for Containers, ...).
About 1-2 s per photo on 1 vCPU; 1 GB of memory is enough.

Then, in the Figmark API's app settings: `SCANNER_URL` = the service's URL,
`SCANNER_TOKEN` = the same token. Unset, Figmark works as before without it.

## Checking it

`node scripts/check-scanner.mjs` (in `npm test`) checks Figmark's side against
a stand-in. To compare the real model on the scan fixtures, see the numbers in
the commit that added this folder: YOLO11s added to the phone's boxes reads all
nine `test-fixtures/scan/` photos right; YOLO11n does not.
