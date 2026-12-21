(function () {
  "use strict";

  var dataElement = document.getElementById("architecture-data");
  if (!dataElement) return;
  var data = JSON.parse(dataElement.textContent || "{}");
  var report = data.report;
  var graph = data.graph;
  if (!report || !graph) return;

  var app = document.getElementById("app");
  var nodeById = new Map(graph.nodes.map(function (node) { return [node.id, node]; }));
  var boundaryByName = new Map(
    report.boundaries.map(function (boundary) { return [boundary.name, boundary]; })
  );
  var apiById = new Map(report.apis.map(function (api) { return [api.id, api]; }));
  var moduleBoundary = new Map();
  var boundarySearchText = new Map();
  var boundaryColors = new Map();
  var moduleColors = new Map();
  var palettes = [
    "#8b9cff",
    "#39d5c8",
    "#f6ad55",
    "#f472b6",
    "#a78bfa",
    "#60a5fa",
    "#34d399",
    "#fbbf24"
  ];

  report.boundaries.forEach(function (boundary, boundaryIndex) {
    boundaryColors.set(boundary.name, palettes[boundaryIndex % palettes.length]);
    boundary.modules.forEach(function (modulePath) {
      moduleBoundary.set(modulePath, boundary.name);
    });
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

  var moduleIndex = 0;
  report.boundaries.forEach(function (boundary) {
    boundary.modules.forEach(function (modulePath) {
      moduleColors.set(
        modulePath,
        palettes[(moduleIndex + 3) % palettes.length]
      );
      moduleIndex++;
    });
  });

  var state = {
    level: "boundary",
    boundary: null,
    module: null,
    selected: null,
    hovered: null,
    query: "",
    publicOnly: false,
    crossModuleOnly: true,
    autoRotate: true
  };

  var initialHash = "";
  try {
    initialHash = decodeURIComponent((window.location.hash || "").replace(/^#/, ""));
  } catch {
    initialHash = "";
  }
  if (initialHash.indexOf("module=") === 0) {
    var initialModule = initialHash.slice("module=".length);
    if (moduleBoundary.has(initialModule)) {
      state.level = "declaration";
      state.module = initialModule;
      state.boundary = moduleBoundary.get(initialModule);
    }
  } else if (initialHash.indexOf("boundary=") === 0) {
    var initialBoundary = initialHash.slice("boundary=".length);
    if (boundaryByName.has(initialBoundary)) {
      state.level = "module";
      state.boundary = initialBoundary;
    }
  }

  var appMarkup = [
    '<header class="topbar">',
    '  <div class="title-block">',
    '    <div class="eyebrow">domain-lang / architecture</div>',
    '    <h1>Architecture viewer <span class="experiment">3D experiment</span></h1>',
    '  </div>',
    '  <div class="summary" id="summary"></div>',
    "</header>",
    '<section class="toolbar" aria-label="Viewer controls">',
    '  <nav class="breadcrumb" id="breadcrumb" aria-label="Breadcrumb"></nav>',
    '  <div class="controls">',
    '    <div class="granularity" id="granularity" role="group" aria-label="Granularity">',
    '      <button type="button" data-level="boundary">Boundaries</button>',
    '      <button type="button" data-level="module">Modules</button>',
    '      <button type="button" data-level="declaration">Declarations</button>',
    "    </div>",
    '    <label class="search-box"><span>Find</span><input id="search" type="search" placeholder="Search nodes" autocomplete="off"></label>',
    '    <label class="check"><input id="public-only" type="checkbox"> Public only</label>',
    '    <label class="check"><input id="cross-module-only" type="checkbox" checked> Cross-module deps</label>',
    '    <button id="back" type="button" class="back">All boundaries</button>',
    "  </div>",
    "</section>",
    '<main class="workspace">',
    '  <section class="canvas-pane" id="canvas-pane" aria-label="3D architecture graph">',
    '    <canvas id="scene-canvas"></canvas>',
    '    <div class="scene-caption" id="scene-caption"></div>',
    '    <div class="scene-legend"><span class="legend-dot boundary-dot"></span>boundary <span class="legend-dot module-dot"></span>module <span class="legend-dot public-dot"></span>public <span class="legend-dot api-dot"></span>API</div>',
    '    <div class="scene-tooltip" id="scene-tooltip"></div>',
    '    <div class="scene-actions" role="group" aria-label="Camera controls">',
    '      <button id="zoom-in" type="button" title="Zoom in" aria-label="Zoom in">+</button>',
    '      <button id="zoom-out" type="button" title="Zoom out" aria-label="Zoom out">−</button>',
    '      <button id="reset-view" type="button" title="Reset camera">Reset</button>',
    '      <label class="spin-toggle" title="Auto-rotate when idle"><input id="auto-rotate" type="checkbox" checked> Orbit</label>',
    "    </div>",
    "  </section>",
    '  <aside class="inspector" id="inspector" aria-label="Details"></aside>',
    "</main>",
    '<footer class="footer">Drag to orbit · scroll or buttons to zoom · click a node · Esc clears selection. Read-only static preview; all data is embedded.</footer>'
  ].join("\n");
  app.classList.add("architecture-app");
  app.innerHTML = appMarkup;

  var summaryElement = document.getElementById("summary");
  var breadcrumbElement = document.getElementById("breadcrumb");
  var granularityElement = document.getElementById("granularity");
  var levelButtons = Array.prototype.slice.call(
    granularityElement.querySelectorAll("button[data-level]")
  );
  var searchInput = document.getElementById("search");
  var publicOnlyInput = document.getElementById("public-only");
  var crossModuleOnlyInput = document.getElementById("cross-module-only");
  var backButton = document.getElementById("back");
  var canvasPane = document.getElementById("canvas-pane");
  var canvas = document.getElementById("scene-canvas");
  var sceneCaption = document.getElementById("scene-caption");
  var sceneTooltip = document.getElementById("scene-tooltip");
  var zoomInButton = document.getElementById("zoom-in");
  var zoomOutButton = document.getElementById("zoom-out");
  var resetViewButton = document.getElementById("reset-view");
  var autoRotateInput = document.getElementById("auto-rotate");
  var inspector = document.getElementById("inspector");
  var ctx = canvas ? canvas.getContext("2d") : null;

  var camera = { yaw: 0.56, pitch: 0.28, distance: 600 };
  var width = 0;
  var height = 0;
  var dpr = 1;
  var stars = [];
  var scene = null;
  var projectedNodes = [];
  var labelBoxes = [];
  var dragState = null;
  var lastInteraction = 0;
  var lastFrameTime = 0;
  var prefersReducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReducedMotion) state.autoRotate = false;

  function html(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function addTo(parent, child) {
    parent.appendChild(child);
    return child;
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

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function hashString(value) {
    var hash = 2166136261;
    for (var index = 0; index < value.length; index++) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return Math.abs(hash);
  }

  function hexToRgb(hex) {
    var normalized = hex.replace("#", "");
    if (normalized.length === 3) {
      normalized = normalized.split("").map(function (part) { return part + part; }).join("");
    }
    var number = parseInt(normalized, 16);
    return { r: (number >> 16) & 255, g: (number >> 8) & 255, b: number & 255 };
  }

  function rgba(color, alpha) {
    var rgb = hexToRgb(color);
    return "rgba(" + rgb.r + ", " + rgb.g + ", " + rgb.b + ", " + alpha + ")";
  }

  function mixColors(left, right, amount) {
    var a = hexToRgb(left);
    var b = hexToRgb(right);
    function channel(value) {
      return Math.round(value).toString(16).padStart(2, "0");
    }
    return "#" +
      channel(a.r + (b.r - a.r) * amount) +
      channel(a.g + (b.g - a.g) * amount) +
      channel(a.b + (b.b - a.b) * amount);
  }

  function ringPoint(index, count, radius) {
    if (count <= 1) return { x: 0, y: 0, z: 0 };
    var angle = (index / count) * Math.PI * 2;
    return { x: Math.cos(angle) * radius, y: 0, z: Math.sin(angle) * radius };
  }

  function fibonacciSphere(index, count, radius) {
    if (count <= 1) return { x: 0, y: 0, z: 0 };
    var y = 1 - (index / (count - 1)) * 2;
    var radial = Math.sqrt(Math.max(0, 1 - y * y));
    var theta = Math.PI * (3 - Math.sqrt(5)) * index;
    return {
      x: Math.cos(theta) * radial * radius,
      y: y * radius,
      z: Math.sin(theta) * radial * radius
    };
  }

  function nodeSearchText(node) {
    if (node.kind === "boundary") {
      return boundarySearchText.get(node.id) || node.label.toLowerCase();
    }
    return [node.label, node.id, node.boundary, node.module || "", node.declarationKind || ""]
      .join(" ")
      .toLowerCase();
  }

  function decorateNode(node) {
    var decorated = Object.assign({}, node);
    if (node.kind === "boundary") {
      decorated.radius = 24;
      decorated.color = boundaryColors.get(node.boundary) || palettes[0];
    } else if (node.kind === "module") {
      decorated.radius = 18;
      decorated.color = moduleColors.get(node.module) || palettes[1];
    } else if (node.kind === "api") {
      decorated.radius = 9;
      decorated.color = "#fbbf24";
    } else {
      decorated.radius = node.public ? 9.5 : 8;
      decorated.color = moduleColors.get(node.module) || palettes[3];
    }
    decorated.searchText = nodeSearchText(node);
    return decorated;
  }

  function resetCamera() {
    camera.yaw = 0.56;
    camera.pitch = 0.28;
    if (state.level === "declaration" && state.module) camera.distance = 470;
    else if (state.level === "declaration" && !state.boundary) camera.distance = 720;
    else camera.distance = 600;
  }

  function updateLocationHash() {
    var suffix = "";
    if (state.module) suffix = "#module=" + encodeURIComponent(state.module);
    else if (state.boundary) suffix = "#boundary=" + encodeURIComponent(state.boundary);
    try {
      var base = window.location.href.split("#")[0];
      window.history.replaceState(null, "", base + suffix);
    } catch {
      // Some file:// contexts restrict history updates; navigation still works.
    }
  }

  function clearQueryAndSelection() {
    state.selected = null;
    state.hovered = null;
    state.query = "";
    searchInput.value = "";
    hideTooltip();
  }

  function showBoundaryOverview() {
    state.level = "boundary";
    state.boundary = null;
    state.module = null;
    clearQueryAndSelection();
    updateLocationHash();
    resetCamera();
    render();
  }

  function focusBoundary(name) {
    state.level = "module";
    state.boundary = name;
    state.module = null;
    clearQueryAndSelection();
    updateLocationHash();
    resetCamera();
    render();
  }

  function focusModule(modulePath) {
    state.level = "declaration";
    state.module = modulePath;
    state.boundary = moduleBoundary.get(modulePath) || state.boundary;
    clearQueryAndSelection();
    updateLocationHash();
    resetCamera();
    render();
  }

  function setLevel(level) {
    if (level === "boundary") {
      state.boundary = null;
      state.module = null;
    } else if (level === "module") {
      state.module = null;
    }
    state.level = level;
    clearQueryAndSelection();
    updateLocationHash();
    resetCamera();
    render();
  }

  function boundarySignalCount(name) {
    return report.signals.filter(function (signal) {
      var details = signal.details || {};
      if (Array.isArray(details.boundaries) && details.boundaries.indexOf(name) >= 0) return true;
      if (details.boundary === name) return true;
      if (Array.isArray(details.modules)) {
        return details.modules.some(function (modulePath) {
          return moduleBoundary.get(modulePath) === name;
        });
      }
      return false;
    }).length;
  }

  function boundarySignals(name) {
    return report.signals.filter(function (signal) {
      var details = signal.details || {};
      if (Array.isArray(details.boundaries) && details.boundaries.indexOf(name) >= 0) return true;
      if (details.boundary === name) return true;
      if (Array.isArray(details.modules)) {
        return details.modules.some(function (modulePath) {
          return moduleBoundary.get(modulePath) === name;
        });
      }
      return false;
    });
  }

  function buildBoundaryLevel() {
    return {
      nodes: graph.nodes.filter(function (node) { return node.kind === "boundary"; }),
      edges: graph.edges.filter(function (edge) { return edge.kind === "boundary-dependency"; })
    };
  }

  function buildModuleLevel() {
    var moduleNodes = graph.nodes.filter(function (node) {
      return node.kind === "module" && (!state.boundary || node.boundary === state.boundary);
    });
    var moduleIds = new Set(moduleNodes.map(function (node) { return node.id; }));
    var aggregated = new Map();
    graph.edges.forEach(function (edge) {
      if (edge.kind !== "declaration-dependency") return;
      var from = nodeById.get(edge.from);
      var to = nodeById.get(edge.to);
      if (!from || !to || !from.module || !to.module) return;
      var fromId = "module:" + from.module;
      var toId = "module:" + to.module;
      if (fromId === toId || !moduleIds.has(fromId) || !moduleIds.has(toId)) return;
      var key = fromId + " -> " + toId;
      var existing = aggregated.get(key);
      if (!existing) {
        existing = { from: fromId, to: toId, count: 0, relationKinds: new Set() };
        aggregated.set(key, existing);
      }
      existing.count += edge.count;
      (edge.relationKinds || []).forEach(function (kind) { existing.relationKinds.add(kind); });
    });
    return {
      nodes: moduleNodes,
      edges: Array.from(aggregated.values()).map(function (edge) {
        return {
          id: "module-dependency:" + edge.from + "->" + edge.to,
          kind: "module-dependency",
          from: edge.from,
          to: edge.to,
          count: edge.count,
          relationKinds: Array.from(edge.relationKinds).sort()
        };
      })
    };
  }

  function buildDeclarationLevel() {
    var visible = graph.nodes.filter(function (node) {
      if (node.kind !== "declaration" && node.kind !== "api") return false;
      if (state.boundary && node.boundary !== state.boundary) return false;
      if (state.module && node.module !== state.module) return false;
      return !state.publicOnly || node.public;
    });
    var visibleIds = new Set(visible.map(function (node) { return node.id; }));
    var visibleEdges = graph.edges.filter(function (edge) {
      if (edge.kind !== "declaration-dependency") return false;
      if (!visibleIds.has(edge.from) || !visibleIds.has(edge.to)) return false;
      if (state.crossModuleOnly && !state.module) {
        var from = nodeById.get(edge.from);
        var to = nodeById.get(edge.to);
        if (from && to && from.module === to.module) return false;
      }
      return true;
    });
    return { nodes: visible, edges: visibleEdges };
  }

  function layoutNodes(nodes, level) {
    var positions = new Map();
    if (level === "boundary" || level === "module") {
      var ringRadius = level === "boundary" ? 205 : 215;
      nodes.forEach(function (node, index) {
        var point = ringPoint(index, nodes.length, ringRadius);
        point.y = nodes.length > 1 ? ((index % 2) * 2 - 1) * 26 : 0;
        positions.set(node.id, point);
      });
      return positions;
    }

    var groups = new Map();
    nodes.forEach(function (node) {
      var key = node.module || "(unscoped)";
      var group = groups.get(key) || [];
      group.push(node);
      groups.set(key, group);
    });
    var groupKeys = Array.from(groups.keys()).sort();
    var centerRadius = groupKeys.length <= 1 ? 0 : groupKeys.length === 2 ? 205 : 235;
    groupKeys.forEach(function (key, groupIndex) {
      var group = groups.get(key);
      group.sort(function (left, right) { return left.id.localeCompare(right.id); });
      var center = groupKeys.length <= 1
        ? { x: 0, y: 0, z: 0 }
        : ringPoint(groupIndex, groupKeys.length, centerRadius);
      var clusterRadius = group.length <= 1
        ? 0
        : groupKeys.length === 1
          ? Math.min(165, 45 + Math.sqrt(group.length) * 30)
          : Math.min(125, 38 + Math.sqrt(group.length) * 19);
      group.forEach(function (node, nodeIndex) {
        var offset = fibonacciSphere(nodeIndex, group.length, clusterRadius);
        positions.set(node.id, {
          x: center.x + offset.x,
          y: center.y + offset.y * 0.85,
          z: center.z + offset.z
        });
      });
    });
    return positions;
  }

  function buildScene() {
    var raw = state.level === "boundary"
      ? buildBoundaryLevel()
      : state.level === "module"
        ? buildModuleLevel()
        : buildDeclarationLevel();
    var nodes = raw.nodes.map(decorateNode);
    var nodeIds = new Set(nodes.map(function (node) { return node.id; }));
    var positions = layoutNodes(nodes, state.level);
    var edges = raw.edges.filter(function (edge) {
      return nodeIds.has(edge.from) && nodeIds.has(edge.to);
    });
    var pairSet = new Set(edges.map(function (edge) { return edge.from + "\u0000" + edge.to; }));
    edges.forEach(function (edge) {
      edge.fromPoint = positions.get(edge.from);
      edge.toPoint = positions.get(edge.to);
      var mid = {
        x: (edge.fromPoint.x + edge.toPoint.x) / 2,
        y: (edge.fromPoint.y + edge.toPoint.y) / 2,
        z: (edge.fromPoint.z + edge.toPoint.z) / 2
      };
      var dx = edge.toPoint.x - edge.fromPoint.x;
      var dz = edge.toPoint.z - edge.fromPoint.z;
      var length = Math.hypot(dx, dz) || 1;
      var hasReverse = pairSet.has(edge.to + "\u0000" + edge.from);
      var side = (hashString(edge.id) % 2 === 0 ? 1 : -1) * (hasReverse ? 28 : 16);
      var lift = state.level === "boundary" ? 48 : state.level === "module" ? 38 : 25 + (hashString(edge.id) % 14);
      edge.control = {
        x: mid.x - (dz / length) * side,
        y: mid.y + lift,
        z: mid.z + (dx / length) * side
      };
    });
    var guides = [];
    if ((state.level === "boundary" || state.level === "module") && nodes.length > 1) {
      guides.push({
        center: { x: 0, y: 0, z: 0 },
        radius: state.level === "boundary" ? 205 : 215,
        color: state.level === "boundary" ? "#7787da" : "#3ea9c0",
        alpha: 0.16
      });
    } else if (state.level === "declaration") {
      var guideGroups = new Map();
      nodes.forEach(function (node) {
        var key = node.module || "(unscoped)";
        var group = guideGroups.get(key) || [];
        group.push(node);
        guideGroups.set(key, group);
      });
      guideGroups.forEach(function (group, key) {
        var sx = 0;
        var sz = 0;
        group.forEach(function (node) {
          var point = positions.get(node.id);
          sx += point.x;
          sz += point.z;
        });
        var cx = sx / group.length;
        var cz = sz / group.length;
        var radius = 0;
        group.forEach(function (node) {
          var point = positions.get(node.id);
          radius = Math.max(radius, Math.hypot(point.x - cx, point.z - cz));
        });
        if (radius > 12) {
          guides.push({
            center: { x: cx, y: 0, z: cz },
            radius: radius + 18,
            color: moduleColors.get(key) || "#7d8de0",
            alpha: 0.13
          });
        }
      });
    }
    return {
      level: state.level,
      nodes: nodes,
      edges: edges,
      positions: positions,
      guides: guides,
      nodeById: new Map(nodes.map(function (node) { return [node.id, node]; }))
    };
  }

  function makeStars(w, h) {
    var result = [];
    for (var index = 0; index < 160; index++) {
      var a = Math.abs(Math.sin(index * 12.9898 + 1.23) * 43758.5453);
      var b = Math.abs(Math.sin(index * 78.233 + 4.17) * 43758.5453);
      result.push({
        x: (a - Math.floor(a)) * w,
        y: (b - Math.floor(b)) * h,
        radius: 0.5 + (index % 5) * 0.22,
        alpha: 0.22 + (index % 7) * 0.055,
        phase: index * 1.7
      });
    }
    return result;
  }

  function resizeCanvas() {
    if (!canvas || !ctx) return;
    var rect = canvasPane.getBoundingClientRect();
    width = Math.max(320, rect.width);
    height = Math.max(400, rect.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    stars = makeStars(width, height);
  }

  function projectWorld(point) {
    var cosYaw = Math.cos(camera.yaw);
    var sinYaw = Math.sin(camera.yaw);
    var x1 = point.x * cosYaw - point.z * sinYaw;
    var z1 = point.x * sinYaw + point.z * cosYaw;
    var cosPitch = Math.cos(camera.pitch);
    var sinPitch = Math.sin(camera.pitch);
    var y2 = point.y * cosPitch - z1 * sinPitch;
    var z2 = point.y * sinPitch + z1 * cosPitch;
    var depth = z2 + camera.distance;
    var focal = Math.min(width, height) * 1.08;
    var scale = focal / Math.max(90, depth);
    return {
      x: width / 2 + x1 * scale,
      y: height / 2 - y2 * scale,
      scale: scale,
      depth: depth
    };
  }

  function quadraticPoint(a, control, b, t) {
    var oneMinus = 1 - t;
    return {
      x: oneMinus * oneMinus * a.x + 2 * oneMinus * t * control.x + t * t * b.x,
      y: oneMinus * oneMinus * a.y + 2 * oneMinus * t * control.y + t * t * b.y,
      z: oneMinus * oneMinus * a.z + 2 * oneMinus * t * control.z + t * t * b.z
    };
  }

  function nodeMatches(node) {
    return !state.query || node.searchText.indexOf(state.query) >= 0;
  }

  function drawStars(time) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (var index = 0; index < stars.length; index++) {
      var star = stars[index];
      var twinkle = 0.72 + 0.28 * Math.sin(time * 0.00035 + star.phase);
      ctx.fillStyle = "rgba(190, 215, 255, " + (star.alpha * twinkle) + ")";
      ctx.beginPath();
      ctx.arc(star.x, star.y, star.radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawGuides(time) {
    if (!scene || !scene.guides) return;
    scene.guides.forEach(function (guide, guideIndex) {
      var segments = 72;
      ctx.save();
      ctx.strokeStyle = rgba(guide.color, guide.alpha);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var step = 0; step <= segments; step++) {
        var angle = (step / segments) * Math.PI * 2;
        var point = projectWorld({
          x: guide.center.x + Math.cos(angle) * guide.radius,
          y: guide.center.y,
          z: guide.center.z + Math.sin(angle) * guide.radius
        });
        if (step === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      }
      ctx.stroke();

      var glintAngle = time * 0.00012 * (guideIndex % 2 === 0 ? 1 : -1) + guideIndex;
      var glintPoint = projectWorld({
        x: guide.center.x + Math.cos(glintAngle) * guide.radius,
        y: guide.center.y,
        z: guide.center.z + Math.sin(glintAngle) * guide.radius
      });
      ctx.globalCompositeOperation = "lighter";
      var glint = ctx.createRadialGradient(
        glintPoint.x, glintPoint.y, 0,
        glintPoint.x, glintPoint.y, 8
      );
      glint.addColorStop(0, rgba("#ffffff", 0.5));
      glint.addColorStop(0.3, rgba(guide.color, 0.4));
      glint.addColorStop(1, rgba(guide.color, 0));
      ctx.fillStyle = glint;
      ctx.beginPath();
      ctx.arc(glintPoint.x, glintPoint.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  function drawEdgeLabel(text, x, y, alpha) {
    ctx.save();
    ctx.font = "600 10px Inter, ui-sans-serif, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(4, 9, 24, " + Math.min(1, alpha * 1.35) + ")";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = "rgba(191, 219, 254, " + Math.min(1, alpha * 1.25) + ")";
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawEdge(edge, time) {
    var fromNode = scene.nodeById.get(edge.from);
    var toNode = scene.nodeById.get(edge.to);
    var matches = !state.query || (nodeMatches(fromNode) && nodeMatches(toNode));
    var focusId = state.hovered !== null ? state.hovered : state.selected;
    var connected = focusId !== null &&
      (edge.from === focusId || edge.to === focusId);
    var alpha = state.level === "boundary" ? 0.64 : state.level === "module" ? 0.42 : 0.23;
    if (!matches) alpha *= 0.1;
    if (focusId !== null && !connected) alpha *= 0.16;
    if (connected) alpha = Math.max(alpha, 0.92);
    if (alpha <= 0.01) return;

    var color = connected
      ? "#93c5fd"
      : mixColors(fromNode.color, toNode.color, 0.52);
    var steps = 22;
    var points = [];
    ctx.save();
    ctx.beginPath();
    for (var step = 0; step <= steps; step++) {
      var t = step / steps;
      var world = quadraticPoint(edge.fromPoint, edge.control, edge.toPoint, t);
      var screen = projectWorld(world);
      points.push({ world: world, screen: screen });
      if (step === 0) ctx.moveTo(screen.x, screen.y);
      else ctx.lineTo(screen.x, screen.y);
    }
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = connected ? 2.2 : state.level === "boundary" ? 1.4 : 1;
    ctx.shadowColor = rgba(color, Math.min(0.8, alpha));
    ctx.shadowBlur = connected ? 8 : 4;
    ctx.stroke();
    ctx.restore();

    var arrowIndex = Math.floor(steps * 0.84);
    var beforeArrow = points[Math.max(0, arrowIndex - 2)].screen;
    var arrow = points[arrowIndex].screen;
    var angle = Math.atan2(arrow.y - beforeArrow.y, arrow.x - beforeArrow.x);
    ctx.save();
    ctx.translate(arrow.x, arrow.y);
    ctx.rotate(angle);
    ctx.fillStyle = rgba(color, Math.min(0.88, alpha * 1.1));
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-7, -3.4);
    ctx.lineTo(-7, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (matches && alpha > 0.18) {
      var particleT = (time * 0.000055 + (hashString(edge.id) % 1000) / 1000) % 1;
      var particleWorld = quadraticPoint(
        edge.fromPoint,
        edge.control,
        edge.toPoint,
        particleT
      );
      var particle = projectWorld(particleWorld);
      var trailT = Math.max(0, particleT - 0.075);
      var trailWorld = quadraticPoint(
        edge.fromPoint,
        edge.control,
        edge.toPoint,
        trailT
      );
      var trail = projectWorld(trailWorld);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      var trailGradient = ctx.createLinearGradient(trail.x, trail.y, particle.x, particle.y);
      trailGradient.addColorStop(0, rgba(color, 0));
      trailGradient.addColorStop(1, rgba(color, Math.min(0.68, alpha)));
      ctx.strokeStyle = trailGradient;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(trail.x, trail.y);
      ctx.lineTo(particle.x, particle.y);
      ctx.stroke();
      var particleGlow = ctx.createRadialGradient(
        particle.x, particle.y, 0, particle.x, particle.y, 8
      );
      particleGlow.addColorStop(0, rgba("#ffffff", Math.min(0.9, alpha * 1.2)));
      particleGlow.addColorStop(0.25, rgba(color, Math.min(0.7, alpha)));
      particleGlow.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = particleGlow;
      ctx.beginPath();
      ctx.arc(particle.x, particle.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    var showLabel = state.level === "boundary" ||
      state.level === "module" ||
      edge.count > 1 ||
      connected;
    if (showLabel && matches && alpha > 0.2) {
      var labelPoint = points[Math.floor(steps / 2)].screen;
      drawEdgeLabel(String(edge.count), labelPoint.x, labelPoint.y - 8, alpha);
    }
  }

  function drawNode(node, p, alpha) {
    var screenRadius = Math.max(3.2, node.radius * p.scale);
    var color = node.color;
    ctx.save();
    ctx.globalAlpha = alpha;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    var glow = ctx.createRadialGradient(p.x, p.y, screenRadius * 0.2, p.x, p.y, screenRadius * 3.5);
    glow.addColorStop(0, rgba(color, state.level === "boundary" ? 0.34 : 0.24));
    glow.addColorStop(0.34, rgba(color, 0.16));
    glow.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, screenRadius * 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (node.kind === "boundary") {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(-0.38);
      ctx.strokeStyle = rgba("#c7d2fe", 0.38);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(0, 0, screenRadius * 1.72, screenRadius * 0.46, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    var core = ctx.createRadialGradient(
      p.x - screenRadius * 0.32,
      p.y - screenRadius * 0.36,
      screenRadius * 0.06,
      p.x,
      p.y,
      screenRadius
    );
    core.addColorStop(0, "#ffffff");
    core.addColorStop(0.25, rgba(color, 0.98));
    core.addColorStop(1, rgba(color, 0.66));
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(p.x, p.y, screenRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = rgba(color, 0.95);
    ctx.lineWidth = 1;
    ctx.stroke();

    if (node.public && node.kind !== "boundary" && node.kind !== "module") {
      ctx.save();
      ctx.strokeStyle = "rgba(153, 246, 228, 0.7)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, screenRadius + 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (state.selected === node.id || state.hovered === node.id) {
      ctx.save();
      var ringColor = state.selected === node.id ? "#ffffff" : "#93c5fd";
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = state.selected === node.id ? 2.2 : 1.5;
      ctx.shadowColor = ringColor;
      ctx.shadowBlur = 9;
      ctx.beginPath();
      ctx.arc(p.x, p.y, screenRadius + (state.selected === node.id ? 8 : 6), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  function boxesOverlap(left, right) {
    return !(
      left.x + left.w < right.x ||
      right.x + right.w < left.x ||
      left.y + left.h < right.y ||
      right.y + right.h < left.y
    );
  }

  function labelPriority(node) {
    if (node.id === state.selected || node.id === state.hovered) return 4;
    if (state.level === "boundary" || state.level === "module") return 3;
    return node.public ? 2 : 1;
  }

  function drawNodeLabel(node, p, alpha) {
    if ((state.query && !nodeMatches(node)) || alpha < 0.18) return;
    var screenRadius = Math.max(3.2, node.radius * p.scale);
    var labelY = p.y + screenRadius + 6;
    var titleFont = state.level === "boundary"
      ? "700 14px Inter, ui-sans-serif, system-ui, sans-serif"
      : state.level === "module"
        ? "700 12px Inter, ui-sans-serif, system-ui, sans-serif"
        : "600 11px Inter, ui-sans-serif, system-ui, sans-serif";
    ctx.save();
    ctx.font = titleFont;
    var titleWidth = ctx.measureText(node.label).width;
    var labelBox = {
      x: p.x - titleWidth / 2 - 4,
      y: labelY - 2,
      w: titleWidth + 8,
      h: state.level === "boundary" ? 45 : state.level === "declaration" && node.kind === "declaration" ? 27 : 16
    };
    var mustShow = node.id === state.selected ||
      node.id === state.hovered ||
      state.level === "boundary" ||
      state.level === "module";
    if (!mustShow && labelBoxes.some(function (box) { return boxesOverlap(box, labelBox); })) {
      ctx.restore();
      return;
    }
    labelBoxes.push(labelBox);

    ctx.globalAlpha = Math.min(1, alpha * 1.1);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "rgba(4, 9, 24, 0.9)";
    ctx.strokeText(node.label, p.x, labelY);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillText(node.label, p.x, labelY);
    if (state.level === "boundary") {
      var boundary = boundaryByName.get(node.label);
      if (boundary) {
        ctx.font = "500 10px Inter, ui-sans-serif, system-ui, sans-serif";
        ctx.fillStyle = "rgba(165, 180, 252, 0.86)";
        ctx.fillText(
          boundary.modules.length + " modules · " + boundary.publicTypes.length + " public types",
          p.x,
          labelY + 18
        );
        if (boundarySignalCount(boundary.name) > 0) {
          ctx.fillStyle = "#fca5a5";
          ctx.fillText(
            boundarySignalCount(boundary.name) + " signal(s)",
            p.x,
            labelY + 32
          );
        }
      }
    } else if (state.level === "declaration" && node.kind === "declaration") {
      ctx.font = "500 9px Inter, ui-sans-serif, system-ui, sans-serif";
      ctx.fillStyle = "rgba(148, 163, 184, 0.9)";
      ctx.fillText(node.declarationKind || "", p.x, labelY + 14);
    }
    ctx.restore();
  }

  function drawScene(time) {
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    drawStars(time);
    if (!scene || scene.nodes.length === 0) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.9)";
      ctx.font = "500 14px Inter, ui-sans-serif, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("No nodes at this granularity.", width / 2, height / 2);
      projectedNodes = [];
      return;
    }
    drawGuides(time);

    var projectedById = new Map();
    projectedNodes = scene.nodes.map(function (node) {
      var point = projectWorld(scene.positions.get(node.id));
      point.node = node;
      point.r = Math.max(3.2, node.radius * point.scale);
      projectedById.set(node.id, point);
      return point;
    });
    var focusId = state.hovered !== null ? state.hovered : state.selected;
    var connectedIds = new Set();
    if (focusId !== null) {
      connectedIds.add(focusId);
      scene.edges.forEach(function (edge) {
        if (edge.from === focusId) connectedIds.add(edge.to);
        if (edge.to === focusId) connectedIds.add(edge.from);
      });
    }
    var depthValues = projectedNodes.map(function (point) { return point.depth; });
    var minimumDepth = Math.min.apply(Math, depthValues);
    var maximumDepth = Math.max.apply(Math, depthValues);
    var depthSpan = Math.max(1, maximumDepth - minimumDepth);
    projectedNodes.forEach(function (point) {
      var depthFactor = 0.72 + 0.28 * (1 - (point.depth - minimumDepth) / depthSpan);
      var alpha = depthFactor;
      if (state.query && !nodeMatches(point.node)) alpha *= 0.12;
      if (focusId !== null && !connectedIds.has(point.node.id)) alpha *= 0.2;
      point.alpha = alpha;
    });

    var sortedEdges = scene.edges.slice().sort(function (left, right) {
      var leftDepth = ((projectedById.get(left.from) || {}).depth || 0) +
        ((projectedById.get(left.to) || {}).depth || 0);
      var rightDepth = ((projectedById.get(right.from) || {}).depth || 0) +
        ((projectedById.get(right.to) || {}).depth || 0);
      return rightDepth - leftDepth;
    });
    sortedEdges.forEach(function (edge) { drawEdge(edge, time); });

    var sortedNodes = projectedNodes.slice().sort(function (left, right) {
      return right.depth - left.depth;
    });
    sortedNodes.forEach(function (point) {
      drawNode(point.node, point, point.alpha);
    });
    labelBoxes = [];
    projectedNodes
      .slice()
      .sort(function (left, right) {
        return labelPriority(right.node) - labelPriority(left.node) || left.depth - right.depth;
      })
      .forEach(function (point) {
        drawNodeLabel(point.node, point, point.alpha);
      });
  }

  function nodeByIdInScene(id) {
    return scene ? scene.nodeById.get(id) : undefined;
  }

  function hitTest(clientX, clientY) {
    if (!canvas || !projectedNodes.length) return null;
    var rect = canvas.getBoundingClientRect();
    var x = clientX - rect.left;
    var y = clientY - rect.top;
    var best = null;
    var bestDistance = Infinity;
    projectedNodes.forEach(function (point) {
      var distance = Math.hypot(point.x - x, point.y - y);
      var threshold = Math.max(11, point.r * 1.8);
      if (distance <= threshold && distance < bestDistance) {
        best = point.node;
        bestDistance = distance;
      }
    });
    return best;
  }

  function hideTooltip() {
    sceneTooltip.style.display = "none";
  }

  function showTooltip(node, clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    var extra = "";
    if (node.kind === "boundary") {
      var boundary = boundaryByName.get(node.boundary);
      if (boundary) {
        extra += " · " + boundary.modules.length + " modules · " +
          boundary.publicTypes.length + " public types";
      }
      var signals = boundarySignalCount(node.boundary);
      if (signals > 0) extra += " · " + signals + " signal(s)";
      extra += " · click to explore";
    } else if (node.kind === "module") {
      extra += node.module && node.boundary
        ? " · " + node.boundary + " boundary · click to explore"
        : " · click to explore";
    } else if (node.kind === "api") {
      var api = apiById.get(node.id.replace(/^api:/, ""));
      if (api) extra += " · " + api.endpoints.length + " endpoints";
      extra += node.public ? " · exported" : " · not exported";
    } else {
      extra += node.public ? " · public" : " · internal";
      extra += " · " + (node.inbound || 0) + " in / " + (node.outbound || 0) + " out";
    }
    sceneTooltip.textContent = node.label + " · " +
      (node.declarationKind || node.kind) + extra;
    sceneTooltip.style.display = "block";
    sceneTooltip.style.left = (clientX - rect.left + 14) + "px";
    sceneTooltip.style.top = (clientY - rect.top + 14) + "px";
  }

  function activateNode(node) {
    if (node.kind === "boundary") {
      focusBoundary(node.boundary);
    } else if (node.kind === "module") {
      focusModule(node.module || node.label);
    } else {
      state.selected = node.id;
      renderInspector();
    }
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

    levelButtons.forEach(function (button) {
      var active = button.dataset.level === state.level;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });

    breadcrumbElement.replaceChildren();
    if (state.level === "boundary" && !state.boundary) {
      addTo(breadcrumbElement, html("span", "crumb-current", "All boundaries"));
    } else {
      var allButton = html("button", "crumb-link", "All");
      allButton.type = "button";
      allButton.addEventListener("click", showBoundaryOverview);
      addTo(breadcrumbElement, allButton);
      if (state.boundary) {
        addTo(breadcrumbElement, html("span", "crumb-separator", "/"));
        var boundaryButton = html("button", "crumb-link", state.boundary);
        boundaryButton.type = "button";
        boundaryButton.addEventListener("click", function () { focusBoundary(state.boundary); });
        addTo(breadcrumbElement, boundaryButton);
      }
      if (state.module) {
        addTo(breadcrumbElement, html("span", "crumb-separator", "/"));
        addTo(breadcrumbElement, html("span", "crumb-current", state.module));
      } else if (!state.boundary) {
        addTo(breadcrumbElement, html("span", "crumb-separator", "/"));
        addTo(breadcrumbElement, html("span", "crumb-current",
          state.level === "module" ? "All modules" : "All declarations"));
      }
    }

    searchInput.placeholder = state.level === "boundary"
      ? "Search boundaries and contents"
      : state.level === "module"
        ? "Search modules"
        : "Search declarations and APIs";
    publicOnlyInput.disabled = state.level !== "declaration";
    crossModuleOnlyInput.disabled = state.level !== "declaration" || Boolean(state.module);
    crossModuleOnlyInput.checked = state.crossModuleOnly && !state.module;
    backButton.disabled = !state.boundary;
    backButton.textContent = "All boundaries";
  }

  function updateCaption() {
    if (!scene) return;
    if (state.level === "boundary") {
      sceneCaption.textContent = "Boundary galaxy · " + scene.nodes.length + " boundaries";
    } else if (state.level === "module") {
      sceneCaption.textContent = state.boundary
        ? "Module orbit · " + state.boundary
        : "Module orbit · " + scene.nodes.length + " modules across all boundaries";
    } else if (state.module) {
      sceneCaption.textContent = "Declaration constellation · " + state.module;
    } else if (state.boundary) {
      sceneCaption.textContent = "Declaration constellation · " + state.boundary;
    } else {
      sceneCaption.textContent = "Declaration constellation · all boundaries";
    }
    if (state.query) {
      var matchCount = scene.nodes.filter(nodeMatches).length;
      sceneCaption.textContent += " · " + matchCount + "/" + scene.nodes.length + " matches";
    }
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

  function boundaryFacts(boundary) {
    var markup = "<dl class=\"facts\">";
    markup += "<dt>Modules</dt><dd>" + escapeHtml(boundary.modules.join(", ") || "—") + "</dd>";
    markup += "<dt>Exported APIs</dt><dd>" + escapeHtml(boundary.exportedApis.join(", ") || "—") + "</dd>";
    markup += "<dt>Exported events</dt><dd>" + escapeHtml(boundary.exportedEvents.join(", ") || "—") + "</dd>";
    markup += "<dt>Public types</dt><dd>" + boundary.publicTypes.length + "</dd>";
    markup += "<dt>Internal types</dt><dd>" + boundary.internalTypes.length + "</dd>";
    markup += "</dl>";
    return markup;
  }

  function nodeInspector(node) {
    var markup = "<h2>" + escapeHtml(node.label) + "</h2>";
    markup += '<div class="badge-row"><span class="badge">' +
      escapeHtml(node.kind === "api" ? "API" : node.declarationKind) + "</span>" +
      (node.public ? '<span class="badge public">public</span>' : '<span class="badge">internal</span>') +
      "</div>";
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
        markup += "<h3>Endpoints</h3>";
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

    var outgoing = graph.edges.filter(function (edge) {
      return edge.kind === "declaration-dependency" && edge.from === node.id;
    });
    var incoming = graph.edges.filter(function (edge) {
      return edge.kind === "declaration-dependency" && edge.to === node.id;
    });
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

  function renderInspector() {
    if (state.selected !== null) {
      var selectedNode = nodeByIdInScene(state.selected);
      if (selectedNode) {
        inspector.innerHTML = nodeInspector(selectedNode);
        return;
      }
    }
    var content = [];
    if (state.level === "boundary") {
      content.push("<h2>Boundary galaxy</h2>");
      content.push('<p class="muted">Each glowing body is a boundary. Curved links are cross-boundary references; click a boundary to see its module orbit.</p>');
      content.push(signalBlock(report.signals, "No architecture signals."));
    } else if (state.boundary) {
      var boundary = boundaryByName.get(state.boundary);
      if (state.module) {
        content.push("<h2>" + escapeHtml(state.module) + "</h2>");
        content.push('<div class="badge-row"><span class="badge">module</span></div>');
        content.push('<dl class="facts"><dt>Boundary</dt><dd>' + escapeHtml(boundary.name) +
          '</dd><dt>Visible nodes</dt><dd>' + scene.nodes.length +
          '</dd><dt>Dependency edges</dt><dd>' + scene.edges.length + "</dd></dl>");
      } else {
        content.push("<h2>" + escapeHtml(boundary.name) + "</h2>");
        content.push('<div class="badge-row"><span class="badge">boundary</span></div>');
        content.push(boundaryFacts(boundary));
      }
      content.push(signalBlock(boundarySignals(boundary.name), "No boundary-specific signals."));
      content.push('<p class="hint">' + (state.module
        ? "Edges show dependencies within this module. Click a declaration or API for details."
        : state.level === "module"
          ? "Click a module to open its declaration constellation."
          : "Edges show aggregated domain dependencies. Click a declaration or API for details.") + "</p>");
    } else {
      content.push("<h2>" + (state.level === "module" ? "All modules" : "All declarations") + "</h2>");
      content.push('<p class="muted">' + (state.level === "module"
        ? "Modules from every boundary on one orbit; click one to inspect its declarations."
        : "Declarations and APIs from every boundary. Use search or cross-module filter to narrow the constellation.") + "</p>");
      content.push(signalBlock(report.signals, "No architecture signals."));
      if (report.diagnostics.length) {
        content.push("<h3>Diagnostics</h3><ul class=\"detail-list\">");
        report.diagnostics.forEach(function (diagnostic) {
          content.push("<li><code>" + escapeHtml(diagnostic.code) + "</code> " +
            escapeHtml(diagnostic.module) + " — " + escapeHtml(diagnostic.message) + "</li>");
        });
        content.push("</ul>");
      }
    }
    inspector.innerHTML = content.join("");
  }

  function render() {
    scene = buildScene();
    if (state.selected !== null && !scene.nodeById.has(state.selected)) state.selected = null;
    updateChrome();
    updateCaption();
    renderInspector();
  }

  function animate(time) {
    var dt = lastFrameTime ? Math.min(0.05, (time - lastFrameTime) / 1000) : 0;
    lastFrameTime = time;
    var now = performance.now();
    if (!dragState && state.autoRotate && state.hovered === null && now - lastInteraction > 1800) {
      camera.yaw += dt * 0.075;
    }
    drawScene(time);
    window.requestAnimationFrame(animate);
  }

  function handlePointerDown(event) {
    if (event.button !== 0) return;
    dragState = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startYaw: camera.yaw,
      startPitch: camera.pitch,
      moved: false
    };
    lastInteraction = performance.now();
    hideTooltip();
    state.hovered = null;
    canvas.style.cursor = "grabbing";
    if (canvas.setPointerCapture) canvas.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event) {
    if (dragState && event.pointerId === dragState.pointerId) {
      var dx = event.clientX - dragState.startX;
      var dy = event.clientY - dragState.startY;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragState.moved = true;
      if (dragState.moved) {
        camera.yaw = dragState.startYaw + dx * 0.008;
        camera.pitch = clamp(dragState.startPitch - dy * 0.006, -1.18, 1.18);
        lastInteraction = performance.now();
        hideTooltip();
      }
      return;
    }
    var hit = hitTest(event.clientX, event.clientY);
    if (hit !== state.hovered) {
      state.hovered = hit ? hit.id : null;
      canvas.style.cursor = hit ? "pointer" : "grab";
    }
    if (hit) showTooltip(hit, event.clientX, event.clientY);
    else hideTooltip();
  }

  function handlePointerUp(event) {
    if (!dragState || event.pointerId !== dragState.pointerId) return;
    var wasClick = !dragState.moved;
    dragState = null;
    if (canvas.releasePointerCapture) canvas.releasePointerCapture(event.pointerId);
    if (wasClick) {
      var hit = hitTest(event.clientX, event.clientY);
      if (hit) activateNode(hit);
      else if (state.selected !== null) {
        state.selected = null;
        renderInspector();
      }
    }
    canvas.style.cursor = "grab";
  }

  levelButtons.forEach(function (button) {
    button.addEventListener("click", function () {
      setLevel(button.dataset.level);
    });
  });
  searchInput.addEventListener("input", function (event) {
    state.query = event.target.value.trim().toLowerCase();
    updateCaption();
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
  backButton.addEventListener("click", showBoundaryOverview);
  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", handlePointerUp);
  canvas.addEventListener("pointercancel", function () {
    dragState = null;
    state.hovered = null;
    hideTooltip();
  });
  canvas.addEventListener("pointerleave", function () {
    state.hovered = null;
    canvas.style.cursor = "grab";
    hideTooltip();
  });
  canvas.addEventListener("wheel", function (event) {
    event.preventDefault();
    camera.distance = clamp(camera.distance * Math.exp(event.deltaY * 0.001), 230, 1300);
    lastInteraction = performance.now();
  }, { passive: false });
  canvas.addEventListener("dblclick", function () {
    var distance = camera.distance;
    resetCamera();
    camera.distance = distance;
  });
  zoomInButton.addEventListener("click", function () {
    camera.distance = clamp(camera.distance * 0.82, 230, 1300);
    lastInteraction = performance.now();
  });
  zoomOutButton.addEventListener("click", function () {
    camera.distance = clamp(camera.distance * 1.22, 230, 1300);
    lastInteraction = performance.now();
  });
  resetViewButton.addEventListener("click", function () {
    resetCamera();
    lastInteraction = performance.now();
  });
  autoRotateInput.addEventListener("change", function (event) {
    state.autoRotate = Boolean(event.target.checked);
    lastInteraction = performance.now();
  });
  window.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && state.selected !== null) {
      state.selected = null;
      renderInspector();
    }
  });
  window.addEventListener("resize", resizeCanvas);

  publicOnlyInput.checked = state.publicOnly;
  crossModuleOnlyInput.checked = state.crossModuleOnly;
  autoRotateInput.checked = state.autoRotate;
  resizeCanvas();
  render();
  window.requestAnimationFrame(animate);
})();
