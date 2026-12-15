// Only selected stills enter this queue. Neither camera video nor original
// files are passed to the preview endpoint.
const OcrPreview = (() => {
  async function read(shot, signal, request) {
    const image = new Image();
    image.src = shot.dataUrl;
    await image.decode();
    if (signal.aborted) return;
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .88));
    if (signal.aborted) return;
    if (!blob || blob.size > 1024 * 1024) throw new Error("Preview unavailable");
    const body = new FormData();
    body.append("image", blob, "preview.jpg");
    const response = await request("/api/preview", { method: "POST", body, signal });
    if (!response.ok) throw new Error("Preview unavailable");
    const result = await response.json();
    if (!result?.fields || !Array.isArray(result.prices)) throw new Error("Invalid preview");
    return result;
  }

  function queue(load, changed, timeoutMs = 12000) {
    let current = null;
    let photos = [];
    function advance() {
      if (current) return;
      const shot = photos.find(item => !item.preview);
      if (!shot) return;
      const controller = new AbortController();
      function finish(result) {
        // Ignore a late response after removal, opt-out or navigation.
        if (current?.controller !== controller) return;
        clearTimeout(current.timeout);
        current = null;
        shot.preview = result || { failed: true };
        changed();
        advance();
      }
      // Image decoding and canvas encoding cannot be cancelled by fetch.
      const timeout = setTimeout(() => {
        controller.abort();
        finish(null);
      }, timeoutMs);
      current = { shot, controller, timeout };
      load(shot, controller.signal).then(finish, () => finish(null));
    }

    function sync(selected) {
      photos = selected;
      if (current && !photos.includes(current.shot)) {
        clearTimeout(current.timeout);
        current.controller.abort();
        current = null;
      }
      advance();
    }

    return { sync };
  }

  return { read, queue };
})();
if (typeof module !== "undefined") module.exports = OcrPreview;
