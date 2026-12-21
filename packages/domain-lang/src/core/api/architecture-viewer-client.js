(function () {
  "use strict";

  var dataElement = document.getElementById("architecture-data");
  if (!dataElement) return;
  var data = JSON.parse(dataElement.textContent || "{}");
  var report = data.report;
  var graph = data.graph;
  if (!report || !graph) return;

  var SVG_NS = "http://www.w3.org/2000/svg";
  var app = document.getElementById("app");
  var nodeById = new Map(graph.nodes.map(function (node) { return [node.id, node]; }));
  var boundaryByName = new Map(report.boundaries.map(function (boundary) { return [boundary.name, boundary]; }));
  var apiById = new Map(report.apis.map(function (api) { return [api.id, api]; }));
  var moduleBoundary = new Map();
  var boundarySearchText = new Map();
  report.boundaries.forEach(function (boundary) {
    boundary.modules.forEach(function (modulePath) { moduleBoundary.set(modulePath, boundary.name); });
    boundarySearchText.set(
      "boundary:" + boundary.name,
      [
        boundary.name,
        boundary.modules.join(" "),
        boundary.exportedApis.join(" "),
        boundary.exportedEvents.join(" "),
        report.declarations
          .filter(function (declaration) { return declaration.boundary === boundary.name; })
          .map(function (declaration) { return declaration.name + " " + declaration.id; })
          .join(" "),
        report.apis
          .filter(function (api) { return api.boundary === boundary.name; })
          .map(function (api) { return api.name + " " + api.id; })
          .join(" ")
      ].join(" ").toLowerCase()
    );
  });

  var state = {
    mode: "overview",
    boundary: null,
    selected: null,
    query: "",
    publicOnly: false,
    crossModuleOnly: true
  };
  var initialHash = decodeURIComponent((window.location.hash || "").replace(/^#/, ""));
  if (initialHash.indexOf("boundary=") === 0) {
    var initialBoundary = initialHash.slice("boundary=".length);
    if (boundaryByName.has(initialBoundary)) {
      state.mode = "detail";
      state.boundary = initialBoundary;
    }
  }
  var renderedNodes = new Map();
  var renderedEdges = [];

  var appMarkup = [
    '<header class="topbar">',
    '  <div class="title-block">',
    '    <div class="eyebrow">domain-lang / architecture</div>',
    '    <h1>Architecture viewer <span class="experiment">experiment</span></h1>',
    '  </div>',
    '  <div class="summary" id="summary"></div>',
    "</header>",
    '<section class="toolbar" aria-label="Viewer controls">',
    '  <nav class="breadcrumb" id="breadcrumb" aria-label="Breadcrumb"></nav>',
    '  <div class="controls">',
    '    <label class="search-box"><span>Find</span><input id="search" type="search" placeholder="Filter nodes" autocomplete="off"></label>',
    '    <label class="check"><input id="public-only" type="checkbox"> Public only</label>',
    '    <label class="check"><input id="cross-module-only" type="checkbox" checked> Cross-module deps</label>',
    '    <button id="back" type="button" class="back">Back to overview</button>',
    "  </div>",
    "</section>",
    '<main class="workspace">',
    '  <section class="canvas-pane" id="canvas-pane" aria-label="Architecture graph"></section>',
    '  <aside class="inspector" id="inspector" aria-label="Details"></aside>',
    "</main>",
    '<footer class="footer">Read-only static preview. Hover an edge for its relation count and kinds; click a node for details.</footer>'
  ].join("\n");
  app.classList.add("architecture-app");
  app.innerHTML = appMarkup;

  var summaryElement = document.getElementById("summary");
  var breadcrumbElement = document.getElementById("breadcrumb");
  var searchInput = document.getElementById("search");
  var publicOnlyInput = document.getElementById("public-only");
  var crossModuleOnlyInput = document.getElementById("cross-module-only");
  var backButton = document.getElementById("back");
  var canvasPane = document.getElementById("canvas-pane");
  var inspector = document.getElementById("inspector");

  function svgElement(tag, attributes) {
    var element = document.createElementNS(SVG_NS, tag);
    Object.keys(attributes || {}).forEach(function (key) {
      if (key === "text") element.textContent = attributes[key];
      else element.setAttribute(key, String(attributes[key]));
    });
    return element;
  }

  function addTo(parent, child) {
    parent.appendChild(child);
    return child;
  }

  function html(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function countLabel(count, singular) {
    return count + " " + (count === 1 ? singular : singular + "s");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[character];
    });
  }

  function boundarySignalCount(name) {
    return report.signals.filter(function (signal) {
      var details = signal.details || {};
      if (Array.isArray(details.boundaries) && details.boundaries.indexOf(name) >= 0) return true;
      if (details.boundary === name) return true;
      if (Array.isArray(details.modules)) {
        return details.modules.some(function (modulePath) { return moduleBoundary.get(modulePath) === name; });
      }
      return false;
    }).length;
  }

  function updateChrome() {
    var summary = report.summary;
    summaryElement.innerHTML = [
      "<span><strong>" + summary.boundaryCount + "</strong> boundaries</span>",
      "<span><strong>" + summary.moduleCount + "</strong> modules</span>",
      "<span><strong>" + summary.declarationCount + "</strong> declarations</span>",
      "<span><strong>" + summary.crossBoundaryDependencyCount + "</strong> cross-boundary refs</span>",
      "<span><strong>" + summary.signalCount + "</strong> signals</span>"
    ].join("");

    breadcrumbElement.replaceChildren();
    if (state.mode === "overview") {
      addTo(breadcrumbElement, html("span", "crumb-current", "Overview"));
    } else {
      var overviewButton = html("button", "crumb-link", "Overview");
      overviewButton.type = "button";
      overviewButton.addEventListener("click", showOverview);
      addTo(breadcrumbElement, overviewButton);
      addTo(breadcrumbElement, html("span", "crumb-separator", "/"));
      addTo(breadcrumbElement, html("span", "crumb-current", state.boundary));
    }

    publicOnlyInput.disabled = state.mode === "overview";
    crossModuleOnlyInput.disabled = state.mode === "overview";
    backButton.disabled = state.mode === "overview";
    searchInput.placeholder = state.mode === "overview"
      ? "Filter boundary names or contents"
      : "Filter declarations and APIs";
  }

  function showOverview() {
    state.mode = "overview";
    state.boundary = null;
    state.selected = null;
    state.query = "";
    searchInput.value = "";
    updateLocationHash(null);
    render();
  }

  function showBoundary(name) {
    state.mode = "detail";
    state.boundary = name;
    state.selected = null;
    state.query = "";
    searchInput.value = "";
    updateLocationHash(name);
    render();
  }

  function updateLocationHash(name) {
    try {
      var base = window.location.href.split("#")[0];
      window.history.replaceState(null, "", name ? base + "#boundary=" + encodeURIComponent(name) : base);
    } catch {
      // Some file:// contexts restrict history updates; navigation still works.
    }
  }

  function selectNode(id) {
    state.selected = id;
    renderedNodes.forEach(function (element, nodeId) {
      element.classList.toggle("selected", nodeId === id);
    });
    renderInspector();
  }

  function wireKeyboard(element, callback) {
    element.setAttribute("tabindex", "0");
    element.setAttribute("role", "button");
    element.addEventListener("keydown", function (event) {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        callback();
      }
    });
  }

  function appendEdge(svgRoot, fromRect, toRect, options) {
    var fromCenter = { x: fromRect.x + fromRect.w / 2, y: fromRect.y + fromRect.h / 2 };
    var toCenter = { x: toRect.x + toRect.w / 2, y: toRect.y + toRect.h / 2 };
    var dx = toCenter.x - fromCenter.x;
    var dy = toCenter.y - fromCenter.y;
    var length = Math.hypot(dx, dy) || 1;
    var start = { x: fromRect.x + fromRect.w / 2, y: fromRect.y + fromRect.h / 2 };
    var end = { x: toCenter.x, y: toCenter.y };
    var pathData;
    var midX;
    var midY;

    if (options.sameColumn) {
      start = { x: fromRect.x + fromRect.w, y: fromCenter.y };
      end = { x: toRect.x + toRect.w, y: toCenter.y };
      pathData = "M " + start.x + " " + start.y +
        " C " + (start.x + 68) + " " + start.y + ", " + (end.x + 68) + " " + end.y +
        ", " + end.x + " " + end.y;
      midX = (start.x + end.x) / 2 + 58;
      midY = (start.y + end.y) / 2;
    } else {
      var tx = dx === 0 ? Infinity : (fromRect.w / 2) / Math.abs(dx);
      var ty = dy === 0 ? Infinity : (fromRect.h / 2) / Math.abs(dy);
      var t = Math.min(tx, ty);
      start = { x: fromCenter.x + dx * t, y: fromCenter.y + dy * t };
      var bx = -dx;
      var by = -dy;
      var btx = bx === 0 ? Infinity : (toRect.w / 2) / Math.abs(bx);
      var bty = by === 0 ? Infinity : (toRect.h / 2) / Math.abs(by);
      var bt = Math.min(btx, bty);
      end = { x: toCenter.x + bx * bt, y: toCenter.y + by * bt };
      var mx = (start.x + end.x) / 2;
      var my = (start.y + end.y) / 2;
      var nx = -dy / length;
      var ny = dx / length;
      var curl = options.curl || 0;
      var cx = mx + nx * curl;
      var cy = my + ny * curl;
      pathData = "M " + start.x + " " + start.y + " Q " + cx + " " + cy + ", " + end.x + " " + end.y;
      midX = (start.x + 2 * cx + end.x) / 4;
      midY = (start.y + 2 * cy + end.y) / 4;
    }

    var edge = svgElement("path", {
      d: pathData,
      fill: "none",
      class: "graph-edge " + options.className,
      "marker-end": "url(#" + options.marker + ")"
    });
    edge.dataset.edgeFrom = options.from;
    edge.dataset.edgeTo = options.to;
    var title = svgElement("title", { text: options.title });
    addTo(edge, title);
    addTo(svgRoot, edge);
    renderedEdges.push({ element: edge, from: options.from, to: options.to });

    if (options.label) {
      var label = svgElement("text", {
        x: midX,
        y: midY,
        "text-anchor": "middle",
        "dominant-baseline": "middle",
        class: "edge-label",
        text: options.label
      });
      addTo(svgRoot, label);
    }
  }

  function addSvgDefs(svgRoot) {
    var defs = svgElement("defs");
    var arrow = svgElement("marker", {
      id: "arrow",
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: 7,
      markerHeight: 7,
      orient: "auto-start-reverse"
    });
    addTo(arrow, svgElement("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: "#64748b" }));
    addTo(defs, arrow);
    var activeArrow = svgElement("marker", {
      id: "arrow-active",
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: 7,
      markerHeight: 7,
      orient: "auto-start-reverse"
    });
    addTo(activeArrow, svgElement("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: "#2563eb" }));
    addTo(defs, activeArrow);
    addTo(svgRoot, defs);
  }

  function applySearch() {
    var query = state.query;
    var nodeMatches = new Map();
    renderedNodes.forEach(function (element, id) {
      var node = nodeById.get(id);
      var text = node.kind === "boundary"
        ? boundarySearchText.get(id) || node.label
        : [node.label, node.id, node.boundary, node.module || "", node.declarationKind || ""]
          .join(" ")
          .toLowerCase();
      var matches = !query || text.indexOf(query) >= 0;
      nodeMatches.set(id, matches);
      element.classList.toggle("dimmed", !matches);
    });
    renderedEdges.forEach(function (edge) {
      var matches = !query || (nodeMatches.get(edge.from) !== false && nodeMatches.get(edge.to) !== false);
      edge.element.classList.toggle("dimmed", !matches);
    });
  }

  function renderOverview() {
    var boundaries = report.boundaries;
    if (boundaries.length === 0) {
      canvasPane.replaceChildren(html("div", "empty-state", "This program has no boundaries."));
      return;
    }

    var cols = boundaries.length <= 3 ? boundaries.length : Math.min(4, Math.ceil(Math.sqrt(boundaries.length)));
    var rows = Math.ceil(boundaries.length / cols);
    var nodeWidth = 250;
    var nodeHeight = 92;
    var gapX = 190;
    var gapY = 130;
    var padding = 64;
    var width = padding * 2 + cols * nodeWidth + (cols - 1) * gapX;
    var height = Math.max(430, padding * 2 + rows * nodeHeight + (rows - 1) * gapY);
    var svgRoot = svgElement("svg", {
      viewBox: "0 0 " + width + " " + height,
      width: width,
      height: height,
      class: "graph-svg",
      "font-family": "Inter, ui-sans-serif, system-ui, sans-serif"
    });
    addSvgDefs(svgRoot);
    var edgeLayer = addTo(svgRoot, svgElement("g", { class: "edge-layer" }));
    var nodeLayer = addTo(svgRoot, svgElement("g", { class: "node-layer" }));

    var positions = new Map();
    boundaries.forEach(function (boundary, index) {
      var col = index % cols;
      var row = Math.floor(index / cols);
      var x = padding + col * (nodeWidth + gapX);
      var y = padding + row * (nodeHeight + gapY);
      positions.set("boundary:" + boundary.name, { x: x, y: y, w: nodeWidth, h: nodeHeight });
    });

    graph.edges.filter(function (edge) { return edge.kind === "boundary-dependency"; }).forEach(function (edge) {
      var from = positions.get(edge.from);
      var to = positions.get(edge.to);
      if (!from || !to) return;
      var hasReverse = graph.edges.some(function (candidate) {
        return candidate.kind === "boundary-dependency" && candidate.from === edge.to && candidate.to === edge.from;
      });
      var via = [];
      if (edge.viaEvents && edge.viaEvents.length) via.push("events: " + edge.viaEvents.join(", "));
      if (edge.viaApis && edge.viaApis.length) via.push("APIs: " + edge.viaApis.join(", "));
      appendEdge(edgeLayer, from, to, {
        from: edge.from,
        to: edge.to,
        className: "boundary-edge",
        marker: "arrow",
        curl: hasReverse ? 34 : 0,
        label: String(edge.count),
        title: edge.from.replace("boundary:", "") + " -> " + edge.to.replace("boundary:", "") +
          " (" + edge.count + " references)" + (via.length ? " / " + via.join(" / ") : "")
      });
    });

    boundaries.forEach(function (boundary) {
      var id = "boundary:" + boundary.name;
      var rect = positions.get(id);
      var group = svgElement("g", { class: "arch-node boundary-node" });
      group.dataset.nodeId = id;
      var card = svgElement("rect", {
        x: rect.x, y: rect.y, width: rect.w, height: rect.h, rx: 18, ry: 18, class: "node-box"
      });
      addTo(group, card);
      addTo(group, svgElement("text", {
        x: rect.x + 20, y: rect.y + 34, class: "node-title", text: boundary.name
      }));
      addTo(group, svgElement("text", {
        x: rect.x + 20, y: rect.y + 56, class: "node-subtitle",
        text: countLabel(boundary.modules.length, "module") + " · " +
          countLabel(boundary.publicTypes.length, "public type")
      }));
      addTo(group, svgElement("text", {
        x: rect.x + 20, y: rect.y + 75, class: "node-subtitle",
        text: countLabel(boundary.exportedApis.length, "API") + " · " +
          countLabel(boundary.exportedEvents.length, "exported event")
      }));
      var signals = boundarySignalCount(boundary.name);
      if (signals > 0) {
        var badge = svgElement("g", { class: "signal-badge" });
        addTo(badge, svgElement("circle", { cx: rect.x + rect.w - 18, cy: rect.y + 19, r: 11 }));
        addTo(badge, svgElement("text", {
          x: rect.x + rect.w - 18, y: rect.y + 23, "text-anchor": "middle", text: String(signals)
        }));
        addTo(group, badge);
      }
      wireKeyboard(group, function () { showBoundary(boundary.name); });
      group.addEventListener("click", function () { showBoundary(boundary.name); });
      addTo(nodeLayer, group);
      renderedNodes.set(id, group);
    });

    canvasPane.replaceChildren(svgRoot);
    applySearch();
  }

  function renderBoundary(name) {
    var boundary = boundaryByName.get(name);
    if (!boundary) {
      showOverview();
      return;
    }
    var modules = boundary.modules.slice();
    if (modules.length === 0) {
      canvasPane.replaceChildren(html("div", "empty-state", "This boundary has no modules."));
      return;
    }

    var padding = 48;
    var columnWidth = 300;
    var columnGap = 110;
    var headerHeight = 56;
    var itemWidth = columnWidth - 36;
    var itemHeight = 44;
    var itemGap = 8;
    var visibleByModule = new Map();

    modules.forEach(function (modulePath) {
      var declarations = report.declarations.filter(function (declaration) {
        if (declaration.boundary !== name || declaration.module !== modulePath) return false;
        return !state.publicOnly || declaration.public;
      }).sort(function (left, right) {
        return (left.kind + ":" + left.name).localeCompare(right.kind + ":" + right.name);
      });
      var apis = report.apis.filter(function (api) {
        if (api.boundary !== name || api.module !== modulePath) return false;
        return !state.publicOnly || api.exported;
      }).sort(function (left, right) { return left.name.localeCompare(right.name); });
      visibleByModule.set(modulePath, { declarations: declarations, apis: apis });
    });

    var width = padding + modules.length * columnWidth + (modules.length - 1) * columnGap + padding;
    var columnLayouts = new Map();
    var height = 600;
    modules.forEach(function (modulePath, moduleIndex) {
      var content = visibleByModule.get(modulePath);
      var y = padding + headerHeight;
      var x = padding + moduleIndex * (columnWidth + columnGap);
      var items = [];

      content.apis.forEach(function (api) {
        var nodeId = "api:" + api.id;
        items.push({ id: nodeId, x: x + 18, y: y, w: itemWidth, h: itemHeight });
        y += itemHeight + itemGap;
      });
      content.declarations.forEach(function (declaration) {
        var nodeId = "declaration:" + declaration.id;
        items.push({ id: nodeId, x: x + 18, y: y, w: itemWidth, h: itemHeight });
        y += itemHeight + itemGap;
      });
      if (items.length === 0) {
        items.push({ empty: true, x: x + 18, y: y, w: itemWidth, h: itemHeight });
        y += itemHeight + itemGap;
      }
      columnLayouts.set(modulePath, {
        x: x,
        y: padding,
        width: columnWidth,
        height: Math.max(130, y - padding + 16),
        items: items
      });
      height = Math.max(height, y + padding + 20);
    });

    var svgRoot = svgElement("svg", {
      viewBox: "0 0 " + width + " " + height,
      width: width,
      height: height,
      class: "graph-svg",
      "font-family": "Inter, ui-sans-serif, system-ui, sans-serif"
    });
    addSvgDefs(svgRoot);
    var groupLayer = addTo(svgRoot, svgElement("g", { class: "group-layer" }));
    var edgeLayer = addTo(svgRoot, svgElement("g", { class: "edge-layer" }));
    var nodeLayer = addTo(svgRoot, svgElement("g", { class: "node-layer" }));
    var positions = new Map();

    modules.forEach(function (modulePath) {
      var layout = columnLayouts.get(modulePath);
      addTo(groupLayer, svgElement("rect", {
        x: layout.x, y: layout.y, width: layout.width, height: layout.height,
        rx: 18, ry: 18, class: "module-box"
      }));
      addTo(groupLayer, svgElement("text", {
        x: layout.x + 18, y: layout.y + 33, class: "module-title", text: modulePath
      }));
      var content = visibleByModule.get(modulePath);
      addTo(groupLayer, svgElement("text", {
        x: layout.x + 18, y: layout.y + 49, class: "module-subtitle",
        text: content.declarations.length + " declarations · " + content.apis.length + " APIs"
      }));
      layout.items.forEach(function (item) {
        if (!item.empty) positions.set(item.id, item);
      });
    });

    var visibleNodeIds = new Set(positions.keys());
    var declarationEdges = graph.edges.filter(function (edge) {
      if (edge.kind !== "declaration-dependency") return false;
      if (!visibleNodeIds.has(edge.from) || !visibleNodeIds.has(edge.to)) return false;
      if (state.crossModuleOnly) {
        var fromNode = nodeById.get(edge.from);
        var toNode = nodeById.get(edge.to);
        if (fromNode && toNode && fromNode.module === toNode.module) return false;
      }
      return true;
    });
    var edgePairs = new Set(declarationEdges.map(function (edge) { return edge.from + "->" + edge.to; }));
    declarationEdges.forEach(function (edge) {
      var from = positions.get(edge.from);
      var to = positions.get(edge.to);
      var fromNode = nodeById.get(edge.from);
      var toNode = nodeById.get(edge.to);
      var sameColumn = fromNode && toNode && fromNode.module === toNode.module;
      var hasReverse = edgePairs.has(edge.to + "->" + edge.from);
      appendEdge(edgeLayer, from, to, {
        from: edge.from,
        to: edge.to,
        className: "dependency-edge",
        marker: "arrow",
        curl: hasReverse && !sameColumn ? 26 : sameColumn ? 0 : 20,
        label: edge.count > 1 ? String(edge.count) : "",
        sameColumn: Boolean(sameColumn),
        title: (fromNode ? fromNode.label : edge.from) + " -> " + (toNode ? toNode.label : edge.to) +
          " (" + edge.count + " references)" +
          (edge.relationKinds && edge.relationKinds.length ? " / " + edge.relationKinds.join(", ") : "")
      });
    });

    function addItemNode(item) {
      if (item.empty) {
        addTo(nodeLayer, svgElement("text", {
          x: item.x + 4, y: item.y + 27, class: "empty-node-text", text: "(no matching nodes)"
        }));
        return;
      }
      var node = nodeById.get(item.id);
      if (!node) return;
      var group = svgElement("g", {
        class: "arch-node " + (node.kind === "api" ? "api-node" : "declaration-node") +
          (node.public ? " is-public" : "")
      });
      group.dataset.nodeId = item.id;
      addTo(group, svgElement("rect", {
        x: item.x, y: item.y, width: item.w, height: item.h, rx: 10, ry: 10, class: "node-box"
      }));
      if (node.kind === "api") {
        addTo(group, svgElement("text", {
          x: item.x + 12, y: item.y + 27, class: "node-kind", text: "API"
        }));
        addTo(group, svgElement("text", {
          x: item.x + 49, y: item.y + 27, class: "node-title small", text: node.label
        }));
      } else {
        addTo(group, svgElement("text", {
          x: item.x + 12, y: item.y + 27, class: "node-title small", text: node.label
        }));
        addTo(group, svgElement("text", {
          x: item.x + item.w - 10, y: item.y + 27, "text-anchor": "end", class: "node-kind",
          text: node.declarationKind || ""
        }));
      }
      var fullTitle = node.label + " · " + (node.declarationKind || (node.kind === "api" ? "api" : "")) +
        " · " + node.module + (node.public ? " · public" : "");
      addTo(group, svgElement("title", { text: fullTitle }));
      wireKeyboard(group, function () { selectNode(item.id); });
      group.addEventListener("click", function () { selectNode(item.id); });
      addTo(nodeLayer, group);
      renderedNodes.set(item.id, group);
      if (state.selected === item.id) group.classList.add("selected");
    }
    columnLayouts.forEach(function (layout) { layout.items.forEach(addItemNode); });

    canvasPane.replaceChildren(svgRoot);
    applySearch();
  }

  function renderInspector() {
    var content = [];
    if (state.mode === "overview") {
      content.push("<h2>Architecture overview</h2>");
      content.push('<p class="muted">Click a boundary card to explore its modules, declarations, APIs and internal dependencies. Use the search box to highlight matching boundary names or contents.</p>');
      content.push(signalBlock(report.signals, "No architecture signals."));
      if (report.diagnostics.length) {
        content.push("<h3>Diagnostics</h3><ul class=\"detail-list\">");
        report.diagnostics.forEach(function (diagnostic) {
          content.push("<li><code>" + escapeHtml(diagnostic.code) + "</code> " +
            escapeHtml(diagnostic.module) + " — " + escapeHtml(diagnostic.message) + "</li>");
        });
        content.push("</ul>");
      }
    } else if (state.selected) {
      var node = nodeById.get(state.selected);
      if (node) content.push(nodeInspector(node));
    } else {
      var boundary = boundaryByName.get(state.boundary);
      content.push("<h2>" + escapeHtml(boundary.name) + "</h2>");
      content.push('<div class="badge-row"><span class="badge">boundary</span></div>');
      content.push("<dl class=\"facts\">");
      content.push("<dt>Modules</dt><dd>" + escapeHtml(boundary.modules.join(", ") || "—") + "</dd>");
      content.push("<dt>Exported APIs</dt><dd>" + escapeHtml(boundary.exportedApis.join(", ") || "—") + "</dd>");
      content.push("<dt>Exported events</dt><dd>" + escapeHtml(boundary.exportedEvents.join(", ") || "—") + "</dd>");
      content.push("<dt>Public types</dt><dd>" + boundary.publicTypes.length + "</dd>");
      content.push("<dt>Internal types</dt><dd>" + boundary.internalTypes.length + "</dd>");
      content.push("</dl>");
      var boundarySignals = report.signals.filter(function (signal) {
        var details = signal.details || {};
        if (Array.isArray(details.boundaries) && details.boundaries.indexOf(boundary.name) >= 0) return true;
        if (details.boundary === boundary.name) return true;
        if (Array.isArray(details.modules)) {
          return details.modules.some(function (modulePath) { return moduleBoundary.get(modulePath) === boundary.name; });
        }
        return false;
      });
      content.push(signalBlock(boundarySignals, "No boundary-specific signals."));
      content.push('<p class="hint">Click a declaration or API node for details. Edges represent aggregated domain dependencies; use the filter above to hide intra-module links.</p>');
    }
    inspector.innerHTML = content.join("");
  }

  function signalBlock(signals, emptyText) {
    if (!signals.length) return '<p class="muted">' + escapeHtml(emptyText) + "</p>";
    var markup = '<div class="signal-list">';
    signals.forEach(function (signal) {
      markup += '<div class="signal-item"><span class="signal-kind">' + escapeHtml(signal.kind) +
        "</span><span>" + escapeHtml(signal.message) + "</span></div>";
    });
    markup += "</div>";
    return markup;
  }

  function nodeInspector(node) {
    var markup = "<h2>" + escapeHtml(node.label) + "</h2>";
    markup += '<div class="badge-row"><span class="badge">' + escapeHtml(node.kind === "api" ? "API" : node.declarationKind) + "</span>" +
      (node.public ? '<span class="badge public">public</span>' : '<span class="badge">internal</span>') + "</div>";
    markup += '<dl class="facts">';
    if (node.kind === "declaration") {
      markup += "<dt>ID</dt><dd><code>" + escapeHtml(node.id.replace(/^declaration:/, "")) + "</code></dd>";
    }
    markup += "<dt>Boundary</dt><dd>" + escapeHtml(node.boundary) + "</dd>";
    markup += "<dt>Module</dt><dd><code>" + escapeHtml(node.module || "—") + "</code></dd>";
    if (node.kind === "declaration") {
      markup += "<dt>References</dt><dd>" + (node.inbound || 0) + " in · " + (node.outbound || 0) + " out</dd>";
    }
    markup += "</dl>";

    if (node.kind === "api") {
      var api = apiById.get(node.id.replace(/^api:/, ""));
      if (api) {
        markup += '<h3>Endpoints</h3>';
        if (api.endpoints.length === 0) markup += '<p class="muted">No endpoints.</p>';
        api.endpoints.forEach(function (endpoint) {
          markup += '<div class="endpoint"><span class="method">' + escapeHtml(endpoint.method) +
            "</span> <code>" + escapeHtml(endpoint.path) + "</code> <span class=\"muted\">" +
            escapeHtml(endpoint.operationId) + "</span></div>";
        });
        if (api.securitySchemeNames.length) {
          markup += '<h3>Security schemes</h3><p>' + escapeHtml(api.securitySchemeNames.join(", ")) + "</p>";
        }
      }
      return markup;
    }

    var outgoing = graph.edges.filter(function (edge) { return edge.kind === "declaration-dependency" && edge.from === node.id; });
    var incoming = graph.edges.filter(function (edge) { return edge.kind === "declaration-dependency" && edge.to === node.id; });
    function relationList(items, fromSide) {
      return items.slice(0, 14).map(function (edge) {
        var otherId = fromSide ? edge.to : edge.from;
        var other = nodeById.get(otherId);
        return '<li><span class="relation-target">' + escapeHtml(other ? other.label : otherId) +
          '</span><span class="relation-meta">' + edge.count + "× " +
          escapeHtml((edge.relationKinds || []).join(", ")) + "</span></li>";
      }).join("");
    }
    if (outgoing.length) {
      markup += "<h3>References out</h3><ul class=\"detail-list\">" + relationList(outgoing, true) + "</ul>";
      if (outgoing.length > 14) markup += '<p class="muted">… ' + (outgoing.length - 14) + " more</p>";
    }
    if (incoming.length) {
      markup += "<h3>Referenced by</h3><ul class=\"detail-list\">" + relationList(incoming, false) + "</ul>";
      if (incoming.length > 14) markup += '<p class="muted">… ' + (incoming.length - 14) + " more</p>";
    }
    return markup;
  }

  function render() {
    renderedNodes.clear();
    renderedEdges = [];
    updateChrome();
    if (state.mode === "overview") renderOverview();
    else renderBoundary(state.boundary);
    renderInspector();
  }

  searchInput.addEventListener("input", function (event) {
    state.query = event.target.value.trim().toLowerCase();
    applySearch();
  });
  publicOnlyInput.addEventListener("change", function (event) {
    state.publicOnly = Boolean(event.target.checked);
    state.selected = null;
    render();
  });
  crossModuleOnlyInput.addEventListener("change", function (event) {
    state.crossModuleOnly = Boolean(event.target.checked);
    render();
  });
  backButton.addEventListener("click", showOverview);

  publicOnlyInput.checked = state.publicOnly;
  crossModuleOnlyInput.checked = state.crossModuleOnly;
  render();
})();
