// Investments — Portfolio Return widget for Scriptable (medium size).
// First run: open in the Scriptable app to log in (credentials are stored in iOS Keychain).
// Subsequent runs (incl. as a widget): fetches /nala/api/widget/portfolio-return/
// and renders a filled area chart. Caches the last successful response so the
// widget keeps showing data when offline (e.g. Wireguard temporarily disconnected).

const CONFIG = {
  API_URL: "http://your-server.local:8765", // reachable via Wireguard
  USER_ID: 1, // your user id
  MONTHS: 12, // 1Y
  NORMALIZE: true, // matches the "Normalized" toggle in PortfolioReturn.jsx
  REFRESH_MINUTES: 30,
};

const KEY_ACCESS = "investments_widget_access";
const KEY_REFRESH = "investments_widget_refresh";
const CACHE_FILE = "investments-widget-portfolio-return.json";

const COLOR_POS = new Color("#2eb872");
const COLOR_NEG = new Color("#e6394a");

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
  a.title = "Investments login";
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
  dc.opaque = false;
  dc.respectScreenScale = true;

  const returns = (data.returns || []).filter(
    (v) => v !== null && v !== undefined,
  );

  const fillPos = new Color("#2eb872", 0.18);
  const fillNeg = new Color("#e6394a", 0.18);

  // Y range with a little padding
  let minY = returns.length ? Math.min(...returns) : 0;
  let maxY = returns.length ? Math.max(...returns) : 0;
  const span = maxY - minY || 1;
  minY -= span * 0.1;
  maxY += span * 0.1;

  // No padding at all — the chart truly fills the canvas edge-to-edge.
  // The y-range already has a 10% buffer so the line never sits on the
  // canvas border; the headline text overlaps the top of the chart on
  // purpose, like a stocks-app widget.
  const padL = 0,
    padR = 0,
    padT = 0,
    padB = 0;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const xAt = (i) => padL + (i / (returns.length - 1)) * innerW;
  const yAt = (v) => padT + ((maxY - v) / (maxY - minY)) * innerH;
  const zeroY = yAt(0);
  const zeroVisible = minY < 0 && maxY > 0;

  if (returns.length < 2) {
    drawHeadline(dc, width, headline, stale);
    return dc.getImage();
  }

  // Horizontal grid
  dc.setStrokeColor(new Color("#888888", 0.25));
  dc.setLineWidth(1.0);
  for (let i = 0; i <= 4; i++) {
    const y = padT + (i / 4) * innerH;
    const p = new Path();
    p.move(new Point(padL, y));
    p.addLine(new Point(width - padR, y));
    dc.addPath(p);
    dc.strokePath();
  }

  // Zero baseline (only drawn if visible inside chart)
  if (zeroVisible) {
    const p = new Path();
    p.move(new Point(padL, zeroY));
    p.addLine(new Point(width - padR, zeroY));
    dc.setStrokeColor(new Color("#888888", 0.45));
    dc.setLineWidth(0.7);
    dc.addPath(p);
    dc.strokePath();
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

  // Fills (each segment closes back along the zero line)
  for (const seg of segments) {
    if (seg.pts.length < 2) continue;
    const path = new Path();
    path.move(new Point(seg.pts[0].x, zeroY));
    for (const p of seg.pts) path.addLine(p);
    path.addLine(new Point(seg.pts[seg.pts.length - 1].x, zeroY));
    path.closeSubpath();
    dc.setFillColor(seg.pos ? fillPos : fillNeg);
    dc.addPath(path);
    dc.fillPath();
  }

  // Stroked line, colored per segment
  for (const seg of segments) {
    if (seg.pts.length < 2) continue;
    const path = new Path();
    path.move(seg.pts[0]);
    for (let i = 1; i < seg.pts.length; i++) path.addLine(seg.pts[i]);
    dc.setStrokeColor(seg.pos ? COLOR_POS : COLOR_NEG);
    dc.setLineWidth(2);
    dc.addPath(path);
    dc.strokePath();
  }

  // End-of-line dot, colored by the final segment
  const lastSeg = segments[segments.length - 1];
  if (lastSeg && lastSeg.pts.length > 0) {
    const last = lastSeg.pts[lastSeg.pts.length - 1];
    dc.setFillColor(lastSeg.pos ? COLOR_POS : COLOR_NEG);
    dc.fillEllipse(new Rect(last.x - 3, last.y - 3, 6, 6));
    dc.setFillColor(new Color("#ffffff"));
    dc.fillEllipse(new Rect(last.x - 1.5, last.y - 1.5, 3, 3));
  }

  // Headline text overlaid on top of the chart (top-left corner).
  drawHeadline(dc, width, headline, stale);

  return dc.getImage();
}

function drawHeadline(dc, width, headline, stale) {
  if (headline === null || headline === undefined) return;
  const sign = headline >= 0 ? "+" : "";
  const text = `${sign}${headline.toFixed(2)}%`;

  dc.setFont(Font.systemFont(48));
  dc.setTextColor(headline >= 0 ? COLOR_POS : COLOR_NEG);
  dc.setTextAlignedLeft();
  dc.drawText(text, new Point(16, 10));

  if (stale) {
    dc.setFont(Font.systemFont(20));
    dc.setTextColor(new Color("#888888"));
    dc.setTextAlignedRight();
    dc.drawTextInRect("cached", new Rect(width - 200, 22, 184, 24));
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

function buildWidget(data, stale) {
  const w = new ListWidget();
  w.backgroundColor = Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e"));
  // Tight padding — the chart image fills the entire available space and the
  // headline % is drawn directly onto the canvas, overlapping the line.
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
  w.backgroundColor = Color.dynamic(new Color("#ffffff"), new Color("#1c1c1e"));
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
