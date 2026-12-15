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
    const dx = Math.max(1, Math.floor(width / 8));
    const dy = Math.max(1, Math.floor(height / 8));
    for (let y = dy; y < height - dy; y++) {
      for (let x = dx; x < width - dx; x++) {
        const i = y * width + x;
        const v = gray[i], l = gray[i-1], r = gray[i+1];
        const u = gray[i-width], d = gray[i+width];
        light += v;
        clipped += Number(v >= 250);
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
    const issue = brightness < 55 ? "dark" : white > 0.28 ? "glare"
      : focus < 0.25 ? "blur" : texture < 0.30 ? "small" : "ready";
    const score = Math.round(100 * (0.6 * focus + 0.4 * texture)
      * Math.min(1, brightness / 85) * (1 - white));
    return { issue, score };
  }

  function preview(source, frame = document.createElement("canvas")) {
    const w = source.videoWidth || source.naturalWidth;
    const h = source.videoHeight || source.naturalHeight;
    if (!w || !h) return null;
    const scale = 320 / Math.max(w, h);
    const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
    if (frame.width !== width || frame.height !== height) {
      frame.width = width;
      frame.height = height;
    }
    const ctx = frame.getContext("2d", {willReadFrequently: true});
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, frame.width, frame.height);
    return measure(ctx.getImageData(0, 0, frame.width, frame.height).data, frame.width, frame.height);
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
      if (dialog.open) dialog.close();
    }

    function hint(text) {
      if (message.textContent !== translate(text)) message.textContent = translate(text);
    }

    async function open(nextSide) {
      if (!navigator.mediaDevices?.getUserMedia || !dialog.showModal) return fallback();
      const id = ++generation;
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
            if (id !== generation) return;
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

    shutter.addEventListener("click", () => {
      const id = generation;
      const photo = document.createElement("canvas");
      photo.width = video.videoWidth;
      photo.height = video.videoHeight;
      if (!photo.width || !photo.height) return;
      shutter.disabled = true;
      const view = side.value;
      photo.getContext("2d").drawImage(video, 0, 0);
      photo.toBlob(blob => {
        if (id !== generation) return;
        close();
        if (!blob) return fallback();
        onShot(new File([blob], Date.now() + ".jpg", { type: "image/jpeg" }), view);
      }, "image/jpeg", 0.94);
    });
    dialog.querySelector("#camera-cancel").addEventListener("click", close);
    dialog.addEventListener("cancel", close);
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", () => { if (document.hidden) close(); });
    return { open, close };
  }

  return { bind, checkPhoto, measure, prompts };
})();

if (typeof module !== "undefined") module.exports = CaptureGuide;
