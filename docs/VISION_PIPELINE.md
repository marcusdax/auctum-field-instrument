# Vision pipeline (Roboflow)

Three camera jobs, each with a model chosen by the simplest prediction type that does the job. Nothing here is deployed yet; no Roboflow project has been created.

| Job | Mode | Prediction type | Starting model | Why |
| --- | --- | --- | --- | --- |
| Green-bean defects on a 350 g sample tray (black, sour, broken, insect-damaged, foreign matter) | Intake QC | Object detection, classes outside COCO | Workspace detection default (Sol/Astra) to bootstrap labels, then trained **RF-DETR nano** | Counting defects per tray needs boxes, not masks; RF-DETR nano runs on a phone after export |
| Leaf disease on a plant photo (coffee leaf rust, cercospora, healthy) | Plot Walk, Origin Audit | Classification by description | **Qwen 3.5 VL 2B** | One label per photo; no training needed to start |
| Drying-bed coverage or canopy outline | Harvest Log, Origin Audit | Instance segmentation outside COCO | **SAM 3** (text prompt) | Needs pixel area, not boxes; expect several prompt attempts |
| Bag labels, scale tickets, lot tags | Intake QC, Container Stuffing | OCR | Inherited PaddleOCR head in `edgeAi.ts` | Already runs offline |

## Getting to a trained defect model

1. Capture 500–1,000 trays. Intake QC (v0.5) already does this: each sealed tray keeps a 1600 px photo plus the QC lead's counts per defect type, so the counts are tray-level labels before any boxes are drawn.
2. Upload to a Roboflow object-detection project.
3. Auto Label with the catalogue default (GPT-6.2 Sol boxes on paid workspaces, GPT-6.1 Terra on free), after previewing one representative tray.
4. A Q-grader reviews every label. SCA defect counts decide grades, so human review is not optional.
5. Train RF-DETR nano; evaluate per class. Move to small only if the evaluation shows the accuracy gain is worth the latency.
6. Export (ONNX/WASM) into `OfflineEdgeDesk` so grading works with no signal.

## Evidence rules

- A model's output is a *derived* value, never a measurement. The Q-grader's confirmed count is what seals.
- The record stores the model id and version with each prediction, so a later re-grade is traceable.
- Photos carry their SHA-256 in the chain; the image itself never enters a model call with a farmer's name attached.
