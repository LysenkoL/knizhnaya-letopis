// The original stays untouched until the crop is explicitly accepted.
export async function editCover(blob, mount, signal) {
  const source = URL.createObjectURL(blob);
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
    if (signal?.aborted || !image.naturalWidth || !image.naturalHeight) return null;
    return await new Promise(resolve => {
      const previous = document.activeElement;
      const layer = document.createElement('dialog');
      layer.className = 'crop-dialog';
      layer.setAttribute('aria-labelledby', 'cropTitle');
      layer.innerHTML = `<form method="dialog" class="crop-sheet">
        <h2 class="h2" id="cropTitle">Обрезать обложку</h2>
        <canvas width="540" height="810" aria-label="Предпросмотр обложки"></canvas>
        <div class="crop-controls">
          <button type="button" class="btn ghost" data-turn>-90°</button>
          <button type="button" class="btn ghost" data-turn>+90°</button>
          <label>Масштаб <input type="range" min="1" max="3" step=".05" value="1" data-zoom></label>
          <label>Влево / вправо <input type="range" min="-1" max="1" step=".025" value="0" data-x></label>
          <label>Вверх / вниз <input type="range" min="-1" max="1" step=".025" value="0" data-y></label>
        </div>
        <div class="crop-actions"><button type="button" class="btn ghost" data-cancel>Отмена</button>
        <button type="button" class="btn accent" data-apply>Применить обрезку</button></div>
      </form>`;
      mount.append(layer);
      const canvas = layer.querySelector('canvas'), ctx = canvas.getContext('2d');
      const [zoom, panX, panY] = ['[data-zoom]','[data-x]','[data-y]'].map(sel => layer.querySelector(sel));
      let turn = 0, closed = false;
      function draw() {
        const {width:w, height:h} = canvas;
        const iw = image.naturalWidth, ih = image.naturalHeight;
        const sideways = !!(turn % 2);
        const rw = sideways ? ih : iw, rh = sideways ? iw : ih;
        const scale = Number(zoom.value) * Math.max(w / rw, h / rh);
        const x = (rw * scale - w) * Number(panX.value) / 2;
        const y = (rh * scale - h) * Number(panY.value) / 2;
        ctx.setTransform(1,0,0,1,0,0);
        ctx.fillStyle = '#fff';
        ctx.fillRect(0,0,w,h);
        ctx.translate(w/2+x,h/2+y);
        ctx.rotate(turn * Math.PI / 2);
        ctx.scale(scale,scale);
        ctx.drawImage(image,-iw/2,-ih/2);
      }
      const abort = () => finish(null);
      function finish(result) {
        if (closed) return;
        closed = true;
        signal?.removeEventListener('abort', abort);
        layer.remove();
        if (previous?.isConnected) previous.focus({preventScroll: true});
        resolve(result);
      }
      signal?.addEventListener('abort', abort, {once:true});
      layer.oncancel = e => { e.preventDefault(); finish(null); };
      layer.querySelector('[data-cancel]').onclick = abort;
      layer.querySelectorAll('[data-turn]').forEach((btn, i) => btn.onclick = () => { turn += i ? 1 : -1; panX.value = panY.value = '0'; draw(); });
      [zoom,panX,panY].forEach(input => input.oninput = draw);
      layer.querySelector('[data-apply]').onclick = e => { e.currentTarget.disabled = true; canvas.toBlob(finish,'image/jpeg',.9); };
      layer.showModal();
      draw();
    });
  } finally { URL.revokeObjectURL(source); }
}
