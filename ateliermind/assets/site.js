/* Independent, data-driven implementation of the inspected visual patterns. */
(() => {
  'use strict';
  const D = window.RESEARCH_DATA || {}, zh = document.documentElement.lang === 'zh';
  const pick = v => typeof v === 'object' && v !== null ? (v[zh ? 'zh' : 'en'] ?? v.en ?? '') : (v ?? '');
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $ = (s, p = document) => p.querySelector(s), $$ = (s, p = document) => [...p.querySelectorAll(s)];
  const say = (en, cn) => zh ? cn : en;
  const save = (name, text, type) => { const u = URL.createObjectURL(new Blob([text], {type})); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); };
  const menu = $('.menu-button');
  if (menu) menu.addEventListener('click', () => { const on = menu.getAttribute('aria-expanded') !== 'true'; menu.setAttribute('aria-expanded', on); $('.nav').classList.toggle('open', on); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu) { menu.setAttribute('aria-expanded', 'false'); $('.nav').classList.remove('open'); } });
  $$('.copy-button').forEach(b => b.addEventListener('click', async () => { try { await navigator.clipboard.writeText($('code', b.parentElement).textContent); b.textContent = say('Copied', '已复制'); } catch { b.textContent = say('Select and copy the text', '请选择文字并复制'); } }));
  $$('[data-filter]').forEach(root => {
    const search = $('input', root), select = $('select', root), region = document.getElementById(root.dataset.filter);
    const apply = () => { const q = (search?.value || '').toLowerCase(), s = select?.value || ''; $$('[data-search]', region).forEach(x => { x.hidden = !(x.dataset.search.toLowerCase().includes(q) && (!s || x.dataset.status === s)); }); const out = $('[data-filter-count]', root); if (out) out.textContent = $$('[data-search]:not([hidden])', region).length; };
    search?.addEventListener('input', apply); select?.addEventListener('change', apply);
  });
  $$('.run-record').forEach(box => $$('.run-filters button', box).forEach(b => b.addEventListener('click', () => { $$('.run-filters button', box).forEach(x => x.setAttribute('aria-pressed', x === b)); $$('tbody tr', box).forEach(r => { r.hidden = b.dataset.status !== 'all' && r.dataset.status !== b.dataset.status; }); })));
  const tocLinks = $$('.toc a');
  if (tocLinks.length && 'IntersectionObserver' in window) {
    const obs = new IntersectionObserver(es => { es.filter(e => e.isIntersecting).forEach(e => tocLinks.forEach(a => a.classList.toggle('active', a.hash === '#' + e.target.id))); }, {rootMargin:'-15% 0px -65% 0px'});
    tocLinks.forEach(a => { const target = document.getElementById(a.hash.slice(1)); if (target) obs.observe(target); });
  }
  const photos = $$('.photo-button');
  if (photos.length) {
    const box = document.createElement('dialog'); box.className = 'lightbox'; box.innerHTML = `<img alt=""><div class="lightbox-controls"><button data-prev aria-label="${say('Previous photo','上一张')}">←</button><span class="lightbox-caption"></span><button data-next aria-label="${say('Next photo','下一张')}">→</button><button data-close>${say('Close','关闭')}</button></div>`; document.body.append(box);
    let at = 0;
    const show = i => { at = (i + photos.length) % photos.length; const im = $('img', photos[at]); $('img', box).src = im.dataset.full || im.src; $('img', box).alt = im.alt; $('.lightbox-caption', box).textContent = im.alt; };
    photos.forEach((p, i) => p.addEventListener('click', () => { show(i); box.showModal(); })); $('[data-close]', box).onclick = () => box.close(); $('[data-prev]', box).onclick = () => show(at - 1); $('[data-next]', box).onclick = () => show(at + 1);
    box.addEventListener('click', e => { if (e.target === box) box.close(); }); box.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') show(at - 1); if (e.key === 'ArrowRight') show(at + 1); });
  }
  $$('[data-sort]').forEach(b => b.addEventListener('click', () => { const table = b.closest('table'), body = $('tbody', table), col = Number(b.dataset.sort), numeric = b.dataset.numeric === 'true', ascending = b.dataset.order !== 'ascending'; b.dataset.order = ascending ? 'ascending' : 'descending'; $$('th', table).forEach(th => th.removeAttribute('aria-sort')); b.closest('th').setAttribute('aria-sort', b.dataset.order); $$('tr', body).sort((a, c) => { const av = a.cells[col].textContent.trim(), cv = c.cells[col].textContent.trim(); const v = numeric ? Number(av) - Number(cv) : av.localeCompare(cv); return ascending ? v : -v; }).forEach(r => body.append(r)); }));

  const NS = 'http://www.w3.org/2000/svg';
  const node = (tag, attrs, parent) => { const n = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k,v]) => k === 'text' ? n.textContent = v : n.setAttribute(k,v)); if (parent) parent.append(n); return n; };
  const numeric = n => typeof n === 'number' && Number.isFinite(n);
  const number = v => Math.abs(v) >= 1000 ? Intl.NumberFormat(zh ? 'zh' : 'en', {notation:'compact',maximumFractionDigits:1}).format(v) : Number(v.toPrecision(4)).toString();
  const nice = (lo, hi, count = 5) => { if (hi === lo) { lo -= Math.abs(lo) * .1 || 1; hi += Math.abs(hi) * .1 || 1; } const raw = (hi - lo) / count, p = 10 ** Math.floor(Math.log10(raw)), a = raw / p, step = (a <= 1 ? 1 : a <= 2 ? 2 : a <= 5 ? 5 : 10) * p; const ticks = []; for (let v = Math.ceil(lo / step) * step; v <= hi + step * .001; v += step) ticks.push(Number(v.toPrecision(10))); return ticks; };
  const color = (root, i) => { const s = getComputedStyle(root); return [s.getPropertyValue('--c1').trim(), s.getPropertyValue('--c2').trim(), s.getPropertyValue('--c3').trim(), '#ba5c28', '#c2b2a2', '#734228'][i % 6]; };
  function chart(root, spec) {
    if (!spec) return;
    if (spec.panels) { root.classList.add('chart-grid'); spec.panels.forEach(p => { const f = document.createElement('figure'); f.className = 'chart'; f.dataset.palette = spec.palette || 'hermes'; root.append(f); chart(f, {...p,palette:p.palette || spec.palette,source:p.source || spec.source}); }); return; }
    root.dataset.palette = spec.palette || 'hermes';
    const series = spec.series || [], visible = new Set(series.map((_, i) => i));
    root.innerHTML = `<div class="chart-heading"><h3>${esc(pick(spec.title))}</h3><div class="chart-actions"><button class="soft-button" data-table aria-pressed="false">${say('Table','表格')}</button><button class="soft-button" data-save>SVG</button></div></div><div class="chart-legend"></div><div class="chart-plot"></div><div class="chart-table" hidden></div><p class="chart-caption">${esc(pick(spec.caption))}${spec.source ? ' · ' + esc(pick(spec.source)) : ''}</p><div class="tooltip" role="status" hidden></div>`;
    const legend = $('.chart-legend', root), plot = $('.chart-plot', root), table = $('.chart-table', root), tip = $('.tooltip', root);
    series.forEach((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed','true'); b.innerHTML = `<i style="background:${color(root,i)}"></i>${esc(pick(s.name))}`; b.onclick = () => { if (visible.has(i) && visible.size > 1) visible.delete(i); else visible.add(i); b.setAttribute('aria-pressed', visible.has(i)); draw(); }; legend.append(b); });
    $('[data-table]', root).onclick = e => { const on = table.hidden; table.hidden = !on; plot.hidden = on; e.currentTarget.setAttribute('aria-pressed', on); e.currentTarget.textContent = on ? say('Chart','图表') : say('Table','表格'); if (!on) draw(); };
    $('[data-save]', root).onclick = () => { const svg = $('svg', plot); if (!svg) return; const copy = svg.cloneNode(true); copy.setAttribute('xmlns', NS); copy.setAttribute('width', svg.viewBox.baseVal.width); copy.setAttribute('height', svg.viewBox.baseVal.height); const style = node('style', {}, copy); style.textContent = `text{font-family:Hanken,Arial,sans-serif}`; if (D.fontData) style.textContent += `@font-face{font-family:Hanken;src:url(data:font/woff2;base64,${D.fontData}) format('woff2');font-weight:400 700}`; save((root.dataset.chart || 'figure') + '.svg', new XMLSerializer().serializeToString(copy), 'image/svg+xml'); };
    function draw() {
      if (plot.hidden) { drawTable(); return; }
      const W = Math.round(root.clientWidth || 760), H = W < 420 ? 290 : (spec.height || 320), left = 62, right = 24, top = 20, bottom = spec.type === 'bar' ? 64 : 54, pw = W-left-right, ph = H-top-bottom;
      plot.innerHTML = ''; tip.hidden = true;
      const svg = node('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':pick(spec.title),tabindex:'0',class:'chart-svg'},plot);
      node('title',{text:pick(spec.title)},svg);
      const styles = getComputedStyle(root), ink = styles.getPropertyValue('--chart-ink').trim(), muted = styles.getPropertyValue('--chart-muted').trim(), grid = styles.getPropertyValue('--grid').trim(), axis = styles.getPropertyValue('--axis').trim();
      const active = series.map((s,i)=>({...s,i})).filter(s => visible.has(s.i));
      const all = series.flatMap(s => s.values || []).filter(v => v && numeric(v[0]) && numeric(v[1]));
      if (!all.length) { node('text',{x:W/2,y:H/2,'text-anchor':'middle',fill:muted,'font-size':14,text:say('No numeric observations','暂无数值数据')},svg); drawTable(); return; }
      const isBar = spec.type === 'bar', cats = spec.categories || [];
      let xmin = spec.xDomain?.[0] ?? Math.min(...all.map(v=>+v[0])), xmax = spec.xDomain?.[1] ?? Math.max(...all.map(v=>+v[0]));
      let ymin = spec.yDomain?.[0] ?? Math.min(...all.map(v=>+v[1]), ...(isBar?[0]:[])), ymax = spec.yDomain?.[1] ?? Math.max(...all.map(v=>+v[1]), ...(isBar?[0]:[]));
      if (xmin === xmax) { xmin -= 1; xmax += 1; } if (ymin === ymax) { ymin -= 1; ymax += 1; }
      if (!spec.yDomain) { const pad=(ymax-ymin)*.1; if (!isBar) ymin-=pad; ymax+=pad; }
      if (isBar) { xmin=-.5; xmax=Math.max(cats.length-1,...all.map(v=>+v[0]))+.5; }
      const X = v => left+(v-xmin)/(xmax-xmin)*pw, Y = v => top+ph-(v-ymin)/(ymax-ymin)*ph;
      nice(ymin,ymax,4).forEach(v => { node('line',{x1:left,x2:W-right,y1:Y(v),y2:Y(v),stroke:grid,'stroke-width':1},svg); node('text',{x:left-9,y:Y(v)+4,fill:muted,'text-anchor':'end','font-size':12,text:number(v)},svg); });
      node('line',{x1:left,x2:W-right,y1:top+ph,y2:top+ph,stroke:axis,'stroke-width':1},svg);
      const xt = isBar ? cats.map((s,i)=>[i,pick(s)]) : nice(xmin,xmax,W < 420?3:6).map(v=>[v,number(v)]);
      xt.forEach(([v,label],i) => { if(isBar && W<420 && cats.length>6 && i%2 && i!==cats.length-1)return; const tx=node('text',{x:X(v),y:top+ph+20,fill:muted,'text-anchor':'middle','font-size':12,text:label},svg); if(isBar && String(label).length>10){tx.textContent=String(label).slice(0,9)+'…';node('title',{text:label},tx);} });
      node('text',{x:left+pw/2,y:H-5,fill:ink,'text-anchor':'middle','font-size':13,text:pick(spec.xLabel)},svg);
      node('text',{x:16,y:top+ph/2,transform:`rotate(-90 16 ${top+ph/2})`,fill:ink,'text-anchor':'middle','font-size':13,text:pick(spec.yLabel)},svg);
      const marks = node('g',{},svg), hitpoints=[];
      active.forEach((s, si) => {
        const c = color(root,s.i), pts = (s.values || []).filter(v=>v && numeric(v[0]) && numeric(v[1]));
        if(isBar){ const group=pw/(xmax-xmin)*.74,bw=group/active.length; pts.forEach(v=>{const x=X(+v[0])-group/2+si*bw,y=Y(+v[1]),zero=Y(0);node('rect',{x,y:Math.min(y,zero),width:Math.max(1,bw-3),height:Math.abs(zero-y),fill:c,rx:2},marks);hitpoints.push({x:x+bw/2,y,v,s,c});}); }
        else { if(spec.type!=='scatter' && spec.type!=='dots'){ const d=pts.map((v,j)=>(j?'L':'M')+X(+v[0])+','+Y(+v[1])).join(' ');node('path',{d,fill:'none',stroke:c,'stroke-width':2.2,'stroke-linecap':'round','stroke-linejoin':'round',...(s.dash?{'stroke-dasharray':'6 4'}:{})},marks); } pts.forEach(v=>{const x=X(+v[0]),y=Y(+v[1]);node('circle',{cx:x,cy:y,r:3.7,fill:c,stroke:'#fff','stroke-width':1.3},marks);hitpoints.push({x,y,v,s,c});}); }
      });
      (spec.annotations || []).forEach(a=>{const x=X(a.x),y=Y(a.y);node('line',{x1:x,y1:y,x2:x,y2:y-22,stroke:axis,'stroke-width':1},svg);node('text',{x:Math.max(left+10,Math.min(W-right-10,x)),y:y-29,fill:ink,'text-anchor':'middle','font-size':12,text:pick(a.text)},svg);});
      const cross=node('line',{x1:0,x2:0,y1:top,y2:top+ph,stroke:axis,'stroke-width':1,'stroke-dasharray':'3 4',visibility:'hidden'},svg);
      let current=0;
      function show(x,clientX,clientY){const selected=active.map(s=>{const p=(s.values||[]).filter(v=>v && numeric(v[0])&&numeric(v[1]));return {s,v:p.reduce((a,b)=>!a||Math.abs(X(+b[0])-x)<Math.abs(X(+a[0])-x)?b:a,null)};}).filter(a=>a.v);if(!selected.length)return; const v=selected[0].v[0];cross.setAttribute('x1',X(v));cross.setAttribute('x2',X(v));cross.setAttribute('visibility','visible'); tip.innerHTML=`<strong>${esc(isBar?pick(cats[v])||v:pick(spec.xLabel)+' '+number(v))}</strong>`+selected.map(a=>`<div>${esc(pick(a.s.name))}: ${esc(number(+a.v[1]))}</div>`).join('');tip.hidden=false;const r=root.getBoundingClientRect();tip.style.left=Math.max(4,Math.min(clientX-r.left+12,W-tip.offsetWidth-5))+'px';tip.style.top=Math.max(0,clientY-r.top-tip.offsetHeight-12)+'px';}
      svg.addEventListener('pointermove',e=>{const r=svg.getBoundingClientRect();show((e.clientX-r.left)*W/r.width,e.clientX,e.clientY);});svg.addEventListener('pointerleave',()=>{tip.hidden=true;cross.setAttribute('visibility','hidden');});
      const xs=[...new Set(all.map(v=>+v[0]))].sort((a,b)=>a-b);
      svg.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight'].includes(e.key))return;e.preventDefault();current=Math.max(0,Math.min(xs.length-1,current+(e.key==='ArrowRight'?1:-1)));const r=svg.getBoundingClientRect();show(X(xs[current]),r.left+X(xs[current]),r.top+ph/2);});
      svg.addEventListener('blur',()=>{tip.hidden=true;cross.setAttribute('visibility','hidden');});
      drawTable();
    }
    function drawTable(){ const active=series.map((s,i)=>({...s,i})).filter(s=>visible.has(s.i)),xs=[...new Set(active.flatMap(s=>(s.values||[]).filter(Boolean).map(v=>+v[0])))].sort((a,b)=>a-b);table.innerHTML=`<table><thead><tr><th>${esc(pick(spec.xLabel))}</th>${active.map(s=>`<th>${esc(pick(s.name))}</th>`).join('')}</tr></thead><tbody>${xs.map(x=>`<tr><td>${esc(spec.categories?pick(spec.categories[x]):number(x))}</td>${active.map(s=>{const v=s.values.find(v=>v&&+v[0]===x);return `<td>${v?esc(number(+v[1])):'—'}</td>`;}).join('')}</tr>`).join('')}</tbody></table>`; }
    new ResizeObserver(draw).observe(root);draw();
  }
  const ready = document.fonts?.ready || Promise.resolve();
  ready.then(() => { $$('[data-chart]').forEach(el=>chart(el,D.charts?.[el.dataset.chart])); });
  window.ResearchWeb = {pick,esc,node,chart,save};
})();
