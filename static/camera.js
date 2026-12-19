// Preview hints are local heuristics. Only an explicit shutter press saves a frame.
const CaptureGuide = (() => {
  const prompts = {
    dark: "Low light. Move into brighter light.",
    glare: "Possible glare. Tilt the package slightly.",
    blur: "Soft focus. Hold steady and focus on the print.",
    small: "Move closer and centre the label.",
    ready: "Hold steady. Check that the print is readable.",
  };

  // Sample the middle of the frame at a fixed scale. A Laplacian measures
  // fine detail while gradients estimate how much of the frame has edges.
  function measure(rgba, width, height) {
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (77 * rgba[i*4] + 150 * rgba[i*4+1] + 29 * rgba[i*4+2]) >> 8;
    }
    let light = 0, clipped = 0, detail = 0, edges = 0, count = 0;
    // Sharp dark print on white paper clips too. Count strokes next to
    // white pixels across the frame, so one glare boundary cannot qualify.
    const strokes = [0, 0, 0, 0];
    const dx = Math.max(1, Math.floor(width / 8));
    const dy = Math.max(1, Math.floor(height / 8));
    for (let y = dy; y < height - dy; y++) {
      for (let x = dx; x < width - dx; x++) {
        const i = y * width + x;
        const v = gray[i], l = gray[i-1], r = gray[i+1];
        const u = gray[i-width], d = gray[i+width];
        light += v;
        if (v >= 250) {
          clipped++;
          if (Math.min(l, r, u, d) < 175) strokes[Math.floor(4 * (x - dx) / (width - 2 * dx))]++;
        }
        detail += (4*v - l - r - u - d) ** 2;
        edges += Number(Math.abs(l-r) + Math.abs(u-d) > 55);
        count++;
      }
    }
    if (!count) return null;
    const brightness = light / count, white = clipped / count;
    // Smooth saturation keeps texture-rich packages distinguishable. This is
    // a framing aid, not an OCR probability or a compliance threshold.
    const focus = detail / (detail + 500 * count);
    const texture = edges / (edges + 0.065 * count);
    const printed = strokes.filter(n => n > count * .002).length >= 3 && texture >= .30 && focus >= .25;
    const glare = printed ? Math.min(white, .15) : white;
    const issue = brightness < 55 ? "dark" : glare > 0.28 ? "glare"
      : focus < 0.25 ? "blur" : texture < 0.30 ? "small" : "ready";
    const score = Math.round(100 * (0.6 * focus + 0.4 * texture)
      * Math.min(1, brightness / 85) * (1 - glare));
    return { issue, score };
  }

  // A warning-free frame wins first. Equal scores keep shutter/upload order.
  function bestFrame(qualities) {
    let index = -1, count = 0, tied = false;
    qualities.forEach((q, i) => {
      if (!Number.isFinite(q?.score)) return;
      count++;
      const best = qualities[index];
      const readiness = Number(q.issue === "ready") - Number(best?.issue === "ready");
      const comparison = best ? readiness || q.score - best.score : 1;
      if (comparison > 0) {
        index = i;
        tied = false;
      } else if (comparison === 0) {
        tied = true;
      }
    });
    return { index, count, tied };
  }

  function bestPerView(photos) {
    const picks = new Set();
    const views = new Set(photos.map(photo => photo.view).filter(view => view && view !== "unknown"));
    for (const view of views) {
      const group = photos.filter(photo => photo.view === view);
      const pick = bestFrame(group.map(photo => photo.quality));
      if (pick.count >= 2 && !pick.tied && group[pick.index].quality.issue === "ready") {
        picks.add(group[pick.index]);
      }
    }
    return picks;
  }

  function preview(source, frame = document.createElement("canvas")) {
    const w = source.videoWidth ?? source.naturalWidth ?? source.width;
    const h = source.videoHeight ?? source.naturalHeight ?? source.height;
    if (!w || !h) return null;
    const scale = 320 / Math.max(w, h);
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    if (frame.width !== width || frame.height !== height) {
      frame.width = width;
      frame.height = height;
    }
    try {
      const ctx = frame.getContext("2d", {willReadFrequently: true});
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source, 0, 0, frame.width, frame.height);
      return measure(ctx.getImageData(0, 0, frame.width, frame.height).data, frame.width, frame.height);
    } catch {
      return null;
    }
  }

  function cloudSize(width, height) {
    const scale = Math.min(1, 6000 / Math.max(width, height), Math.sqrt(2000000 / (width * height)));
    return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))];
  }

  async function cloudCopy(file, url) {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      return file; // The server may still support this format.
    }
    const [width, height] = cloudSize(img.naturalWidth, img.naturalHeight);
    if (width === img.naturalWidth && height === img.naturalHeight) return file;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .94));
    if (!blob) throw new Error("Cannot prepare upload copy");
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + "-upload.jpg", {type: "image/jpeg"});
  }

  async function checkPhoto(url) {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
      return preview(img);
    } catch {
      // The server can decode formats (including HEIC) unsupported by this browser.
      return null;
    }
  }

  // Browser detection is optional and ephemeral. The server always re-reads
  // the actual uploaded pixels, independent of what passed through the preview.
  async function liveDetector() {
    if (!window.BarcodeDetector) return null;
    try {
      const supported = await BarcodeDetector.getSupportedFormats();
      const formats = ["ean_13", "qr_code"].filter(f => supported.includes(f));
      return formats.length ? new BarcodeDetector({ formats }) : null;
    } catch {
      return null;
    }
  }

  function bind(dialog, translate, onShot, fallback) {
    const video = dialog.querySelector("video");
    const shutter = dialog.querySelector("#camera-shutter");
    const automatic = dialog.querySelector("#camera-auto");
    const message = dialog.querySelector("#camera-prompt");
    const score = dialog.querySelector("#camera-score");
    const side = dialog.querySelector("select");
    const codeHint = dialog.querySelector("#camera-code");
    const frame = document.createElement("canvas");
    let generation = 0, timer;
    const stop = stream => stream?.getTracks().forEach(track => track.stop());

    function close() {
      generation++;
      clearInterval(timer);
      stop(video.srcObject);
      video.srcObject = null;
      frame.width = 0;
      if (dialog.open) dialog.close();
    }

    function hint(text) {
      if (message.textContent !== translate(text)) message.textContent = translate(text);
    }

    async function open(nextSide) {
      if (!navigator.mediaDevices?.getUserMedia || !dialog.showModal) return fallback();
      const id = ++generation;
      side.disabled = automatic.disabled = false;
      side.value = nextSide;
      score.textContent = "";
      codeHint.textContent = "";
      hint("Starting camera…");
      shutter.disabled = true;
      dialog.showModal();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (generation !== id) return stop(stream);
        video.srcObject = stream;
        const failed = () => {
          if (id !== generation) return;
          close();
          fallback();
        };
        stream.getVideoTracks()[0].addEventListener("ended", failed, { once: true });
        await video.play();
        if (generation !== id) return;
        shutter.disabled = false;
        hint(prompts.ready);
        let detector, detecting = false;
        liveDetector().then(value => { detector = value; });
        timer = setInterval(async () => {
          if (id !== generation || video.readyState < 2) return;
          const stats = preview(video, frame);
          if (!stats) return;
          score.textContent = stats.score + "/100";
          hint(prompts[stats.issue]);
          if (!detector || detecting) return;
          detecting = true;
          try {
            const codes = await detector.detect(video);
            if (id !== generation || shutter.disabled) return;
            const label = codes.some(code => code.format === "ean_13") ? "EAN-13"
              : codes.some(code => code.format === "qr_code") ? translate("QR code detected") : "";
            if (codeHint.textContent !== label) codeHint.textContent = label;
          } catch {
            detector = null;
            if (id === generation) codeHint.textContent = "";
          } finally {
            detecting = false;
          }
        }, 350);
      } catch {
        if (generation !== id) return;
        close();
        fallback();
      }
    }

    shutter.addEventListener("click", async () => {
      if (shutter.disabled || !dialog.open) return;
      const id = generation;
      const view = side.value;
      const burst = automatic.checked;
      shutter.disabled = side.disabled = automatic.disabled = true;
      clearInterval(timer);
      score.textContent = codeHint.textContent = "";
      hint(burst ? "Hold still while we compare frames." : "Saving photo…");
      try {
        const shot = await captureFrames(video, frame, burst, () => id === generation);
        if (id !== generation) return;
        if (!shot) throw new Error("Camera frame unavailable");
        const blob = await new Promise(resolve => shot.canvas.toBlob(resolve, "image/jpeg", 0.94));
        if (id !== generation) return;
        if (!blob) throw new Error("Camera encoding failed");
        close();
        onShot(new File([blob], Date.now() + ".jpg", { type: "image/jpeg" }), view, shot.count);
      } catch {
        if (id !== generation) return;
        close();
        fallback();
      }
    });
    dialog.querySelector("#camera-cancel").addEventListener("click", close);
    dialog.addEventListener("cancel", close);
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", () => { if (document.hidden) close(); });
    return { open, close };
  }

  // Freeze before scoring so the encoded pixels belong to the winning frame.
  // Reuse two full-size buffers regardless of the number of samples.
  async function captureFrames(video, frame, automatic, active) {
    let best = null, candidate = null;
    const qualities = [];
    for (let i = 0; i < (automatic ? 3 : 1); i++) {
      if (i) await new Promise(resolve => setTimeout(resolve, 140));
      if (!active()) return null;
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) break;
      try {
        candidate ??= video.ownerDocument.createElement("canvas");
        if (candidate.width !== video.videoWidth || candidate.height !== video.videoHeight) {
          candidate.width = video.videoWidth;
          candidate.height = video.videoHeight;
        }
        candidate.getContext("2d").drawImage(video, 0, 0);
      } catch {
        // A later frame may become unavailable. Keep a usable earlier photo.
        break;
      }
      const quality = automatic ? preview(candidate, frame) : null;
      qualities.push(quality);
      if (!best || bestFrame(qualities).index === i) [best, candidate] = [candidate, best];
      if (!quality) break;
    }
    return best && { canvas: best, count: bestFrame(qualities).count };
  }

  return { bind, bestFrame, bestPerView, captureFrames, checkPhoto, cloudCopy, cloudSize, measure, prompts };
})();

if (typeof module !== "undefined") module.exports = CaptureGuide;
