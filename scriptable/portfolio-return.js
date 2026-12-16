// Growth Rings — Portfolio Return widget for Scriptable (medium size).
// First run: open in the Scriptable app to log in (credentials are stored in iOS Keychain).
// Subsequent runs (incl. as a widget): fetches /nala/api/widget/portfolio-return/
// and renders a filled area chart. Caches the last successful response so the
// widget keeps showing data when offline (e.g. Wireguard temporarily disconnected).

const CONFIG = {
  API_URL: "http://your-server.local:8765", // reachable via Wireguard
  USER_ID: 1, // your user id
  MONTHS: 12, // 1Y
  NORMALIZE: true, // matches the "Normalized" toggle in PortfolioReturn.jsx
  GRADIENT_LAYERS: 10, // chart fill fade — more = smoother gradient
  BACKGROUND: "dark", // "dark" | "bright" | "auto" (auto = follow system appearance)
  REFRESH_MINUTES: 300,
};

const KEY_ACCESS = "investments_widget_access";
const KEY_REFRESH = "investments_widget_refresh";
const CACHE_FILE = "investments-widget-portfolio-return.json";

const COLOR_POS = new Color("#66C464");
const COLOR_NEG = new Color("#e6394a");

// Background presets: top → bottom hex.
const BG_GRADIENTS = {
  dark: ["#313031", "#151515"],
  bright: ["#ffffff", "#f0efef"],
};

function resolveBackground() {
  if (CONFIG.BACKGROUND === "auto") {
    return Device.isUsingDarkAppearance()
      ? BG_GRADIENTS.dark
      : BG_GRADIENTS.bright;
  }
  return BG_GRADIENTS[CONFIG.BACKGROUND] || BG_GRADIENTS.dark;
}

function parseHex(hex) {
  const h = hex.replace("#", "");
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

function toHex(r, g, b) {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

// ---------- auth ----------

async function login(username, password) {
  const req = new Request(`${CONFIG.API_URL}/nala/api/auth/login/`);
  req.method = "POST";
  req.headers = { "Content-Type": "application/json" };
  req.body = JSON.stringify({ username, password });
  const res = await req.loadJSON();
  if (!res.access || !res.refresh) {
    throw new Error("Login failed: " + JSON.stringify(res));
  }
  Keychain.set(KEY_ACCESS, res.access);
  Keychain.set(KEY_REFRESH, res.refresh);
}

async function refreshTokens() {
  if (!Keychain.contains(KEY_REFRESH)) return null;
  const req = new Request(`${CONFIG.API_URL}/nala/api/auth/refresh/`);
  req.method = "POST";
  req.headers = { "Content-Type": "application/json" };
  req.body = JSON.stringify({ refresh: Keychain.get(KEY_REFRESH) });
  try {
    const res = await req.loadJSON();
    if (res && res.access) {
      Keychain.set(KEY_ACCESS, res.access);
      if (res.refresh) Keychain.set(KEY_REFRESH, res.refresh);
      return res.access;
    }
  } catch (e) {
    console.warn("refresh failed: " + e);
  }
  return null;
}

async function authedGet(url) {
  let access = Keychain.contains(KEY_ACCESS) ? Keychain.get(KEY_ACCESS) : null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!access) {
      access = await refreshTokens();
      if (!access)
        throw new Error(
          "Not authenticated. Open the script in Scriptable to log in.",
        );
    }
    const req = new Request(url);
    req.method = "GET";
    req.headers = { Authorization: `Bearer ${access}` };
    const data = await req.loadJSON();
    const status = (req.response && req.response.statusCode) || 200;
    if (status === 401 && attempt === 0) {
      access = null;
      continue;
    }
    if (status >= 400)
      throw new Error(`HTTP ${status}: ${JSON.stringify(data)}`);
    return data;
  }
  throw new Error("Auth retry exhausted");
}

async function promptLogin() {
  const a = new Alert();
  a.title = "Growth Rings login";
  a.message = "One-time login. Tokens are stored in iOS Keychain.";
  a.addTextField("Username");
  a.addSecureTextField("Password");
  a.addAction("Log in");
  a.addCancelAction("Cancel");
  const idx = await a.present();
  if (idx === -1) return false;
  await login(a.textFieldValue(0), a.textFieldValue(1));
  return true;
}

// ---------- cache ----------

function cachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), CACHE_FILE);
}

function saveCache(data) {
  try {
    FileManager.local().writeString(cachePath(), JSON.stringify(data));
  } catch (e) {
    console.warn("cache write failed: " + e);
  }
}

function loadCache() {
  const fm = FileManager.local();
  const p = cachePath();
  if (!fm.fileExists(p)) return null;
  try {
    return JSON.parse(fm.readString(p));
  } catch (e) {
    return null;
  }
}

// ---------- chart ----------

function drawChart(data, width, height, headline, stale) {
  const dc = new DrawContext();
  dc.size = new Size(width, height);
  dc.opaque = true;
  dc.respectScreenScale = true;

  // Paint the background gradient first so it sits below everything else.
  // (DrawContext has no native gradient — we fake it with horizontal stripes.)
  drawBackgroundGradient(dc, width, height);

  const returns = (data.returns || []).filter(
    (v) => v !== null && v !== undefined,
  );

  // Faked vertical gradient — the per-layer alpha is interpolated so the
  // bottom-most (full-area) layer has α=0 and the top-most (thin band at
  // the line) has α=PEAK_ALPHA. Cumulative alpha at any point is the sum
  // of every layer that covers it, which fades smoothly from ~PEAK_ALPHA *
  // N/2 at the line down to 0 at the baseline — so there's no visible
  // horizontal edge where the fill ends.
  const POS_HEX = "#66C464";
  const NEG_HEX = "#e6394a";
  const PEAK_ALPHA = 0.10;

  // Y range with a little padding
  let minY = returns.length ? Math.min(...returns) : 0;
  let maxY = returns.length ? Math.max(...returns) : 0;
  const span = maxY - minY || 1;
  minY -= span * 0.1;
  maxY += span * 0.1;

  // Slightly larger inset for the chart than the text uses (24 for the text
  // bounding box, 30 here) so the chart aligns with the *visible* glyphs of
  // the headline rather than with the bbox edge.
  const padL = 30,
    padR = 30,
    padT = 30,
    padB = 30;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const xAt = (i) => padL + (i / (returns.length - 1)) * innerW;
  const yAt = (v) => padT + ((maxY - v) / (maxY - minY)) * innerH;
  const zeroY = yAt(0);

  // Day-over-day change in % points (last point minus the previous one).
  const daily =
    returns.length >= 2
      ? returns[returns.length - 1] - returns[returns.length - 2]
      : null;

  if (returns.length < 2) {
    drawHeadline(dc, width, height, headline, stale, daily);
    return dc.getImage();
  }

  // Split the polyline into contiguous same-sign segments,
  // inserting interpolated points exactly at each zero crossing.
  const segments = [];
  let current = null;
  function pushPoint(x, y, pos) {
    if (!current || current.pos !== pos) {
      if (current) segments.push(current);
      current = { pos, pts: [] };
    }
    current.pts.push(new Point(x, y));
  }
  for (let i = 0; i < returns.length; i++) {
    const v = returns[i];
    const pos = v >= 0;
    const x = xAt(i);
    const y = yAt(v);
    if (i > 0) {
      const prevV = returns[i - 1];
      const prevPos = prevV >= 0;
      if (prevPos !== pos) {
        const prevX = xAt(i - 1);
        const t = prevV / (prevV - v); // 0..1, fraction of segment to the crossing
        const crossX = prevX + t * (x - prevX);
        // Close out previous segment at zero, then start new segment at zero.
        pushPoint(crossX, zeroY, prevPos);
        pushPoint(crossX, zeroY, pos);
      }
    }
    pushPoint(x, y, pos);
  }
  if (current) segments.push(current);

  // Skip the bg gradient under the chart line — paint a solid block of the
  // gradient's BOTTOM color from the line down to the canvas bottom. The
  // gradient stays visible above the line; below the line it's flat black
  // (or the bright theme's flat bottom shade).
  const [, bgBottomHex] = resolveBackground();
  const backdropColor = new Color(bgBottomHex);
  for (const seg of segments) {
    if (seg.pts.length < 2) continue;
    const path = new Path();
    path.move(new Point(seg.pts[0].x, height));
    for (const p of seg.pts) path.addLine(p);
    path.addLine(new Point(seg.pts[seg.pts.length - 1].x, height));
    path.closeSubpath();
    dc.setFillColor(backdropColor);
    dc.addPath(path);
    dc.fillPath();
  }

  // Fills — N stacked layers per segment to approximate a vertical gradient
  // that fades from the line toward the zero baseline. The k-th layer's
  // bottom edge follows the segment's line, scaled toward zeroY by
  // `fraction`. Layer 0 is the full area (bottom == zeroY); the last layer
  // is a thin band that only hugs the line.
  for (const seg of segments) {
    if (seg.pts.length < 2) continue;
    const baseHex = seg.pos ? POS_HEX : NEG_HEX;
    for (let k = 1; k < CONFIG.GRADIENT_LAYERS; k++) {
      // k=0 would be the full area (bottom at zeroY) but with α=0 — skip it.
      const fraction = (CONFIG.GRADIENT_LAYERS - k) / CONFIG.GRADIENT_LAYERS;
      const alpha = (k / (CONFIG.GRADIENT_LAYERS - 1)) * PEAK_ALPHA;
      const path = new Path();
      path.move(seg.pts[0]);
      for (let i = 1; i < seg.pts.length; i++) path.addLine(seg.pts[i]);
      for (let i = seg.pts.length - 1; i >= 0; i--) {
        const p = seg.pts[i];
        path.addLine(new Point(p.x, p.y + (zeroY - p.y) * fraction));
      }
      path.closeSubpath();
      dc.setFillColor(new Color(baseHex, alpha));
      dc.addPath(path);
      dc.fillPath();
    }
  }

  // Stroked line, colored per segment
  for (const seg of segments) {
    if (seg.pts.length < 2) continue;
    const path = new Path();
    path.move(seg.pts[0]);
    for (let i = 1; i < seg.pts.length; i++) path.addLine(seg.pts[i]);
    dc.setStrokeColor(seg.pos ? COLOR_POS : COLOR_NEG);
    dc.setLineWidth(4);
    dc.addPath(path);
    dc.strokePath();
  }

  // Headline text overlaid on top of the chart (top-left corner).
  drawHeadline(dc, width, height, headline, stale, daily);

  return dc.getImage();
}

function drawHeadline(dc, width, height, headline, stale, daily) {
  if (headline === null || headline === undefined) return;
  const sign = headline >= 0 ? "+" : "";
  const text = `${sign}${headline.toFixed(2)}%`;

  dc.setFont(Font.systemFont(48));
  dc.setTextColor(headline >= 0 ? COLOR_POS : COLOR_NEG);
  dc.setTextAlignedLeft();
  dc.drawText(text, new Point(24, 24));

  // Day-over-day variation under the headline, smaller, bold, with an arrow.
  if (daily !== null && daily !== undefined && Math.abs(daily) >= 0.005) {
    const arrow = daily >= 0 ? "▲" : "▼";
    const deltaText = `${arrow} ${Math.abs(daily).toFixed(2)}%`;
    dc.setFont(Font.boldSystemFont(28));
    dc.setTextColor(daily >= 0 ? COLOR_POS : COLOR_NEG);
    dc.setTextAlignedLeft();
    dc.drawText(deltaText, new Point(24, 96));
  }

  if (stale) {
    dc.setFont(Font.systemFont(20));
    dc.setTextColor(new Color("#888888"));
    dc.setTextAlignedCenter();
    dc.drawTextInRect("cached", new Rect(0, height - 48, width, 24));
    dc.setTextAlignedLeft();
  }
}

// ---------- widget ----------

function formatDate(iso) {
  const [y, m, d] = iso.split("-");
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1]} ${y}`;
}

function drawBackgroundGradient(dc, width, height) {
  const [topHex, bottomHex] = resolveBackground();
  const top = parseHex(topHex);
  const bottom = parseHex(bottomHex);
  const stripes = 60;
  for (let i = 0; i < stripes; i++) {
    const t = i / (stripes - 1);
    const r = Math.round(top[0] + (bottom[0] - top[0]) * t);
    const g = Math.round(top[1] + (bottom[1] - top[1]) * t);
    const b = Math.round(top[2] + (bottom[2] - top[2]) * t);
    dc.setFillColor(new Color(toHex(r, g, b)));
    const y0 = Math.floor((i / stripes) * height);
    const y1 = Math.ceil(((i + 1) / stripes) * height);
    dc.fillRect(new Rect(0, y0, width, y1 - y0 + 1));
  }
}

function applyWidgetGradient(w) {
  // Used only by the error widget (which has no chart image to bake into).
  const [topHex, bottomHex] = resolveBackground();
  const g = new LinearGradient();
  g.colors = [new Color(topHex), new Color(bottomHex)];
  g.locations = [0, 1];
  g.startPoint = new Point(0.5, 0);
  g.endPoint = new Point(0.5, 1);
  w.backgroundGradient = g;
  w.backgroundColor = new Color(bottomHex);
}

function buildWidget(data, stale) {
  const w = new ListWidget();
  // The chart canvas paints the gradient itself, so we set NO widget
  // background — otherwise iOS would composite the widget gradient over the
  // chart image and hide it.
  w.setPadding(0, 0, 0, 0);
  w.refreshAfterDate = new Date(
    Date.now() + CONFIG.REFRESH_MINUTES * 60 * 1000,
  );

  const headline = data.all_time_return ?? data.current;
  // backgroundImage fills the whole widget rect (under any system rounding),
  // so the chart truly runs edge-to-edge — addImage leaves a frame of widget
  // chrome around the image even with setPadding(0).
  const img = drawChart(data, 660, 310, headline, stale);
  w.backgroundImage = img;

  return w;
}

function buildErrorWidget(message) {
  const w = new ListWidget();
  applyWidgetGradient(w);
  w.setPadding(14, 14, 14, 14);
  const t = w.addText("Portfolio Return");
  t.font = Font.semiboldSystemFont(12);
  t.textColor = Color.gray();
  w.addSpacer(6);
  const e = w.addText(message);
  e.font = Font.systemFont(11);
  e.textColor = COLOR_NEG;
  return w;
}

// ---------- main ----------

async function run() {
  let data,
    stale = false;
  try {
    if (!Keychain.contains(KEY_ACCESS) && !Keychain.contains(KEY_REFRESH)) {
      if (config.runsInWidget) throw new Error("Not authenticated.");
      const ok = await promptLogin();
      if (!ok) {
        Script.complete();
        return;
      }
    }
    const url = `${CONFIG.API_URL}/nala/api/widget/portfolio-return/?user_ids=${CONFIG.USER_ID}&months=${CONFIG.MONTHS}&normalize=${CONFIG.NORMALIZE}`;
    data = await authedGet(url);
    saveCache(data);
  } catch (e) {
    console.warn(e);
    data = loadCache();
    stale = true;
    if (!data) {
      const w = buildErrorWidget(String(e.message || e));
      if (config.runsInWidget) Script.setWidget(w);
      else await w.presentMedium();
      Script.complete();
      return;
    }
  }

  const widget = buildWidget(data, stale);
  if (config.runsInWidget) Script.setWidget(widget);
  else await widget.presentMedium();
  Script.complete();
}

await run();
