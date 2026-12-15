"""Train YOLO11n from a pinned upstream checkpoint and export a static CPU model."""
import argparse
import hashlib
from pathlib import Path

import onnx
from ultralytics import YOLO

from detector_dataset import DATA, SEED

BASE_SHA = "0ebbc80d4a7680d14987a577cd21342b65ecfd94632bd9a8da63ae6417644ee1"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("base", type=Path)
    parser.add_argument("--data", type=Path, default=DATA / "corpus/data.yaml")
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--name", default="yolo11n")
    parser.add_argument("--size", type=int, default=416)
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--lr", type=float, default=.002)
    args = parser.parse_args()
    if hashlib.sha256(args.base.read_bytes()).hexdigest() != BASE_SHA:
        raise ValueError("Unexpected YOLO11n checkpoint")
    model = YOLO(str(args.base))
    model.train(data=str(args.data.resolve()), project=str(DATA / "runs"), name=args.name,
                seed=SEED, device=args.device, imgsz=args.size, batch=8, epochs=args.epochs, workers=0,
                freeze=10, amp=False, plots=False, optimizer="AdamW", lr0=args.lr,
                fliplr=0, flipud=0, mosaic=.25, close_mosaic=3, patience=20)
    best = YOLO(str(model.trainer.best))
    path = best.export(format="onnx", imgsz=args.size, device="cpu", opset=12,
                       dynamic=False, simplify=False, nms=False)
    graph = onnx.load(path)
    del graph.metadata_props[:]
    onnx.checker.check_model(graph)
    dest = Path(path).with_name("declarations.onnx")
    onnx.save(graph, dest)
    print(dest, hashlib.sha256(dest.read_bytes()).hexdigest())


if __name__ == "__main__":
    main()
