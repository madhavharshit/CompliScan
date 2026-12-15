# CompliScan declaration detector

`declarations.onnx` is an experimental fine-tune of [Ultralytics YOLO11n](https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt) by the CompliScan project, 15 December 2026. The detection head was trained for five package fields and exported at a fixed resolution. Local training metadata was removed. See the [included AGPL-3.0 license](LICENSE), [Ultralytics licensing information](https://www.ultralytics.com/license) and [upstream implementation](https://github.com/ultralytics/ultralytics/tree/v8.4.239). Review the licensing requirements before distribution or deployment.

- The [training recipe and evaluation](../benchmarks/india/detector.md) cover the data sources, split, limitations and reproduction steps.
- The [training script](../scripts/train_detector.py) checks the base checkpoint. The [inference code](../app/detector.py) checks the shipped model's SHA-256 before loading.
- The input is RGB float32 in [0, 1], letterboxed to 416 × 416 with padding 114. The output is 1 × 9 × 3549. Each candidate has center x, center y, width, height and scores for MRP, net quantity, date, product name and manufacturer, in that order.
- The model only locates candidate areas. A score cannot establish a printed value or compliance. Small-print detection failed on this small test split. Keep the feature opt-in.
