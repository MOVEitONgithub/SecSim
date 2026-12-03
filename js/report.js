// Project reports share the simulator's model and diagram renderers.
(function () {
  "use strict";
  const M = window.SecSimModel;
  const lanes = ["current", "proposed"];
  const width = 1280, height = 720;
  const measure = document.createElement("canvas").getContext("2d");
  const font = "22px Arial";

  function wrap(text) {
    measure.font = font;
    const lines = [];
    let line = "";
    for (const word of String(text).split(/\s+/)) {
      const next = line ? line + " " + word : word;
      if (measure.measureText(next).width <= width - 104) { line = next; continue; }
      if (line) lines.push(line);
      line = "";
      for (const char of word) {
        if (measure.measureText(line + char).width > width - 104) { lines.push(line); line = ""; }
        line += char;
      }
    }
    lines.push(line);
    return lines;
  }

  function report(state, cat) {
    const pages = [], c = state.customer, components = M.selectedComps(state, cat);
    function section(title, rows) {
      let lines = [];
      function flush() { pages.push({title, lines}); lines = []; }
      for (const row of rows.length ? rows : ["None recorded."]) {
        for (const paragraph of String(row).split(/\r?\n/)) {
          const parts = wrap(paragraph);
          if (lines.length && parts.length <= 16 && parts.length + lines.length > 16) flush();
          for (const line of parts) {
            if (lines.length === 16) flush();
            lines.push(line);
          }
        }
      }
      if (lines.length) flush();
    }
    const refs = fact => (fact.sources || []).map(id => "[" + id + "]").join(" ");
    const fact = f => f ? [f.text, f.status, f.note, refs(f)].filter(Boolean).join(" · ") : "";
    section("Project overview", [c.projectName || "Untitled project", c.company || "Company unspecified",
      c.description || "No requirements recorded.", "Enabled zones · " + (Object.keys(c.zones).filter(k => c.zones[k]).join(", ") || "none"),
      "Modelled from documented and assumed capabilities. Real outcomes depend on configuration and licences.",
      "Include unverified capabilities · " + (state.includeUnverified ? "Yes" : "No")]);
    section("Server inventory", c.servers.map(s => [s.name, s.role, s.zone, s.os, s.cpu + " cores", s.ramGB + " GB RAM", s.diskGB + " GB disk", "Switch: " + (s.switch || "inferred")].join(" · ")));
    section("Network devices", c.network.map(n => [n.name, n.type, n.zone, "Uplink: " + (n.uplink || "inferred")].join(" · ")));
    section("Current controls", c.tools.map(t => [t.name, (cat.genericControls[t.category] || {}).label, t.host, t.retired ? "Retired in proposal" : "Retained in proposal", "ASSUMED"].filter(Boolean).join(" · ")));
    section("Proposed products", cat.products.filter(p => state.proposed.products.includes(p.id)).flatMap(p => [p.name + " · " + fact(p.description),
      ...components.filter(x => x.p.id === p.id).map(({c}) => "• " + [c.name, c.placement, state.proposed.placement[c.id] === "__new__" ? "New host" : state.proposed.placement[c.id], fact(c.role)].filter(Boolean).join(" · "))]));
    for (const p of cat.products.filter(p => state.proposed.products.includes(p.id))) {
      const rows = [];
      for (const {c} of components.filter(x => x.p.id === p.id)) {
        if (!c.hw) continue;
        const sizing = spec => spec ? [spec.cpu ?? "?", spec.ramGB ?? "?", spec.diskGB ?? "?"].join(" / ") : "unpublished";
        rows.push([c.name, "CPU cores / GB RAM / GB disk", "Minimum " + sizing(c.hw.min), "Recommended " + sizing(c.hw.rec),
          (c.hw.os || []).join(", "), fact(c.hw)].filter(Boolean).join(" · "));
      }
      for (const port of p.ports || []) rows.push([port.from + " → " + port.to, port.port, port.purpose, fact(port)].join(" · "));
      for (const cap of p.capabilities || []) rows.push([cap.cap + " → " + cap.outcome, cap.requires && cap.requires.text, fact(cap)].filter(Boolean).join(" · "));
      if (rows.length) section(p.name, rows);
    }
    for (const lane of lanes) {
      for (const [kind, build] of [["Block diagram", M.blockModel], ["Deployment diagram", M.deployModel]]) {
        pages.push({title: kind + " · " + lane, diagram: build(state, cat, lane)});
      }
    }
    const hw = M.hardwareCheck(state, cat);
    const labels = {fit:"Documented prerequisites fit", warn:"Prerequisite warning", belowrec:"Below recommendation", unknown:"Incomplete sizing data", none:"No customer host required"};
    section("Hardware checks", hw.products.flatMap(p => [p.p.name + " · " + labels[p.kind], ...p.problems.map(i => i.text), ...p.unknowns.map(n => "Partial or unverified sizing · " + n)]));
    section("Host placement", [...hw.hosts.flatMap(h => [h.server.name + " · " + h.comps.map(x => x.c.name).join(", "),
      "Summed minimum / recommended · " + Object.entries(h.req).map(([k,v]) => k + " " + v.min + " / " + v.rec + (v.unknown.length ? " (+ unknown)" : "")).join(" · "),
      ...h.issues.map(i => i.text)]), ...hw.unplaced.map(x => "Unplaced · " + x.c.name)]);
    section("Endpoint prerequisites", hw.agents.map(({c}) => c.name + " · " + (c.hw ? [c.hw.note, c.hw.status, refs(c.hw), (c.hw.os || []).join(", ")].filter(Boolean).join(" · ") : "Unverified")));
    for (const sc of cat.scenarios) {
      const [current, proposed] = lanes.map(lane => M.evaluate(state, cat, lane, sc));
      for (const [i, ev] of [current, proposed].entries()) {
        section(sc.name + " · " + lanes[i], [sc.summary, ...ev.results.map((r,j) => {
          const p = r.provider;
          return [j + 1 + ". " + r.step.label, r.outcome, p && p.label, p && p.product, p && (p.assumed ? "ASSUMED" : p.status), p && refs(p), p ? p.note : r.note, r.bypassNote].filter(Boolean).join(" · ");
        }), ev.verdict.text, ...(i ? [M.compare(current, proposed)] : [])]);
      }
    }
    for (const lane of lanes) {
      const t = M.trafficAnalysis(state, cat, lane);
      if (lane === "current") section("Traffic assumptions", cat.network.params.map(p => p.label + " · " + t.params[p.id]));
      section("Traffic paths · " + lane, t.flows.flatMap(f => [f.label, ...(f.unreachable ? [f.unreachable] : [
        f.path.map(n => n.label).join(" → "), f.hops + " hops · ≈ " + f.latency + " ms · " + f.inspections + " TLS inspection points",
        f.hairpin ? f.hairpin.reason : "No hairpin", ...f.notes])]));
      section("Bypasses · " + lane, t.bypasses.map(b => [b.what, b.bypasses, fact(b)].join(" · ")));
      section("Certificate pinning · " + lane, t.pinning.map(r => [r.entry.client, r.entry.server, fact(r.entry.pins), fact(r.entry.action),
        "Office inspection: " + (r.office.join(", ") || "none"), "Remote inspection: " + (r.remote.join(", ") || "none")].join(" · ")));
    }
    section("Source directory", Object.entries(cat.sources).flatMap(([id,s]) => ["[" + id + "] " + s.title + " · accessed " + s.accessed, s.url || "(document supplied by the project owner, no web link)"]));
    return pages;
  }

  async function diagramImage(page, index) {
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-20000px;top:0;width:1200px;pointer-events:none";
    host.setAttribute("aria-hidden","true");
    document.body.append(host);
    try {
      const {el} = window.SecSimDiagrams.render(host, page.diagram, {uid:"report-" + index, title:page.title});
      const copy = el.cloneNode(true), box = el.viewBox.baseVal;
      const nodes = Array.from(el.querySelectorAll("*"));
      const props = ["fill","stroke","stroke-width","stroke-dasharray","stroke-linecap","stroke-linejoin","opacity","font-family","font-size","font-weight","text-anchor","dominant-baseline","color"];
      copy.querySelectorAll("*").forEach((node,i) => {
        const style = getComputedStyle(nodes[i]);
        props.forEach(key => node.style.setProperty(key, style.getPropertyValue(key)));
      });
      copy.setAttribute("width", box.width);
      copy.setAttribute("height", box.height);
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
      await img.decode();
      return img;
    } finally { host.remove(); }
  }

  async function download(format, state, cat) {
    const pages = report(state,cat);
    const name = (state.customer.projectName || "SecSim project").replace(/[<>:"/\\|?*\x00-\x1f]/g,"-").slice(0,100);
    const pdf = format === "pdf" ? new window.jspdf.jsPDF({orientation:"landscape",unit:"pt",format:[960,540],compress:true}) : null;
    const deck = pdf ? null : new window.PptxGenJS();
    if (deck) { deck.layout = "LAYOUT_WIDE"; deck.title = name; }
    for (const [index,page] of pages.entries()) {
      const canvas = document.createElement("canvas");
      canvas.width = width * 1.5; canvas.height = height * 1.5;
      const ctx = canvas.getContext("2d");
      ctx.scale(1.5,1.5);
      const slide = deck && deck.addSlide();
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0,0,width,height);
      ctx.fillStyle = "#126c72"; ctx.fillRect(0,0,width,8);
      if (slide) slide.addShape(deck.ShapeType.rect,{x:0,y:0,w:13.333,h:.08,line:{transparency:100},fill:{color:"126C72"}});
      function textLine(value, x, y, size, color, bold) {
        ctx.font = (bold ? "bold " : "") + size + "px Arial";
        ctx.fillStyle = "#" + color;
        ctx.fillText(value,x,y);
        if (slide) slide.addText(value,{x:x/96,y:(y-size)/96,w:(width-x-24)/96,h:(size+8)/96,
          margin:0,fontFace:"Arial",fontSize:size*.75,bold,color,breakLine:false,wrap:false,valign:"mid"});
      }
      textLine("SECSIM   /   PROJECT REPORT",52,51,16,"126C72",true);
      textLine(page.title,52,106,36,"142D42",true);
      textLine("Modelled results    ·    " + (index+1) + " / " + pages.length,52,689,16,"546877",false);
      if (page.diagram) {
        const img = await diagramImage(page,index);
        const ratio = Math.min((width-96)/img.width,525/img.height), w=img.width*ratio,h=img.height*ratio;
        const x=(width-w)/2, y=130+(525-h)/2;
        ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
        ctx.fillRect(x,y,w,h);
        ctx.drawImage(img,x,y,w,h);
        if (slide) {
          const crop=document.createElement("canvas");
          crop.width=Math.ceil(w*1.5); crop.height=Math.ceil(h*1.5);
          crop.getContext("2d").drawImage(canvas,x*1.5,y*1.5,w*1.5,h*1.5,0,0,crop.width,crop.height);
          slide.addImage({data:crop.toDataURL(),x:x/96,y:y/96,w:w/96,h:h/96});
        }
      } else {
        page.lines.forEach((line,i) => textLine(line,52,163+i*31,22,"263E50",false));
      }
      if (pdf) {
        if (index) pdf.addPage();
        pdf.addImage(canvas.toDataURL("image/jpeg",.91),"JPEG",0,0,960,540);
      }
      canvas.width = canvas.height = 1;
    }
    if (pdf) pdf.save(name + ".pdf");
    else await deck.writeFile({fileName:name + ".pptx",compression:true});
  }
  window.SecSimReport = {download};
})();
