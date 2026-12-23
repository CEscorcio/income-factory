import type {
  AnalysisMap,
  Config,
  FileLink,
  IncomeMap,
  Position,
  QualityItem,
  RefPrice,
  SetState,
  Thesis,
  Theses,
  Wealth,
} from './types';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { PageErrorBoundary } from './components/ErrorBoundary';
import { StockPage } from './pages/StockPage';
import { moveBondInterest } from './lib/assets';
import { TickerCtx } from './components/ui';
import { benchmarksStale, fetchBenchmarkCache } from './lib/benchmarks';
import { CUR_YEAR, DATA_YEARS, DCFG, SOLD_DEFAULTS, portfolioLabel, monthlyExpensesTotal } from './lib/constants';
import { buildDataFile, combineDataFiles, emptyDataset, mergeLegacyIncome, normalizeConfig, openFilesPicker, readDataFile, saveJsonFile } from './lib/dataFile';
import type { DataFileRead } from './lib/dataFile';
import { currencySymbol, cx, enrich, getAv, getSoldDivTotal, getSoldSummary } from './lib/fifo';
import { makeFxLookup } from './lib/fx';
import { attachIncomeTickerLookup, buildPosMap, buildQualMap, cleanQuality, getQual, incomeByYear, normTicker, normalizeIncomeKeys } from './lib/portfolio';
import { PRICE_KEY_PREFIX, readPriceKey, writePriceKey } from './lib/priceApi';
import { PRICE_PROVIDERS, priceFreshness, referencePrice } from './lib/prices';
import { calcScore } from './lib/scoring';
import { applyAutoQuality } from './lib/autoQuality';
import { filePermission, loadFileHandle, pickDataFile, storeFileHandle, writeDataFile } from './lib/fileSync';
import type { WritableHandle } from './lib/fileSync';
import { buildFetched, effectiveTheses, fetchDue, fetchFinnhubAll, fetchableTickers, stripFetchedCopies } from './lib/fetchedFundamentals';
import { STORAGE_READ_ERRORS, dbg, dbs } from './lib/storage';
import { normalizeTheses } from './lib/thesisData';
import { applyAnnualCapitalGainsTax, buildCapitalGainsEvents, whtRateForCountry } from './lib/tax';
import { csvEscapeCell, errMessage, removeStorageBatch, writeStorageBatch } from './lib/utils';
import { validateValuationHistory } from './lib/validation';
import { investmentLot, investmentsOf, wealthInvestments } from './lib/wealth';
import { AnalysisPage } from './pages/AnalysisPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { Conf } from './pages/ConfigPage';
import { Dash } from './pages/DashboardPage';
import { DividendosPage } from './pages/DividendsPage';
import { Port } from './pages/HoldingsPage';
import { PatrimonioPage } from './pages/NetWorthPage';
import { TaxCalcPage } from './pages/TaxPage';
import { TesesPage } from './pages/TesesPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { APP_RELEASE } from './release';
import { isBond } from './lib/assets';

// On import, a price already in the app that is newer than the one in the file wins:
// re-importing an older export must not roll prices (and their date/source) back.
export function keepNewerPrices(
  imported: Position[] | null | undefined,
  current: Position[] | null | undefined,
): { positions: Position[]; kept: number } {
  const byT = new Map((current || []).map((p) => [p.t, p]));
  let kept = 0;
  const positions = (imported || []).map((p) => {
    const c = byT.get(p.t);
    if (!c || !(c.cv > 0) || !c.cvAsOf || (p.cvAsOf && p.cvAsOf >= c.cvAsOf)) return p;
    kept++;
    return { ...p, cv: c.cv, cvAsOf: c.cvAsOf, ...(c.cvSource ? { cvSource: c.cvSource } : {}) };
  });
  return { positions, kept };
}
export function keepNewerConfigPrices<C extends Partial<Config>>(
  imported: C | null | undefined,
  current: Partial<Config> | null | undefined,
): { config: C | null | undefined; kept: number } {
  if (!imported || !current) return { config: imported, kept: 0 };
  let kept = 0;
  const config: C = { ...imported };
  const refs: Record<string, RefPrice> = { ...(imported.refPrices || {}) };
  Object.entries(current.refPrices || {}).forEach(([t, c]) => {
    const i = refs[t];
    if (c && c.cv > 0 && c.asOf && (!i || !i.asOf || c.asOf > i.asOf)) {
      refs[t] = c;
      kept++;
    }
  });
  if (Object.keys(refs).length) config.refPrices = refs;
  if (current.fxEurUsdAsOf && (!imported.fxEurUsdAsOf || current.fxEurUsdAsOf > imported.fxEurUsdAsOf)) {
    config.fxEurUsd = current.fxEurUsd;
    config.fxEurUsdAsOf = current.fxEurUsdAsOf;
    kept++;
  }
  if (
    current.quotesImportedAt &&
    (!imported.quotesImportedAt || current.quotesImportedAt > imported.quotesImportedAt)
  ) {
    config.quotesImportedAt = current.quotesImportedAt;
    config.quotesSource = current.quotesSource;
  }
  return { config, kept };
}
// #acao/<ticker> opens that stock's page.
const tickerFromHash = (): string | null => {
  const m = window.location.hash.match(/^#acao\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
};
export function App() {
  const [tab, setTabRaw] = useState("dashboard");
  // A stock's own page is a hash route (#acao/KO), so the browser's back button and links work.
  const [selectedTicker, setSelectedTicker] = useState<string | null>(() => tickerFromHash());
  const stockScroll = useRef(0);
  useEffect(() => {
    const onNav = () => setSelectedTicker(tickerFromHash());
    window.addEventListener("popstate", onNav);
    window.addEventListener("hashchange", onNav);
    return () => {
      window.removeEventListener("popstate", onNav);
      window.removeEventListener("hashchange", onNav);
    };
  }, []);
  const openTicker = useCallback((t: string) => {
    if (!tickerFromHash()) stockScroll.current = window.scrollY;
    window.history.pushState({ ifStock: true }, "", "#acao/" + encodeURIComponent(t));
    setSelectedTicker(t);
  }, []);
  const closeTicker = useCallback(() => {
    if ((window.history.state as { ifStock?: boolean } | null)?.ifStock) window.history.back();
    else {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setSelectedTicker(null);
    }
  }, []);
  // Back on the list: return to where it was scrolled.
  const prevTicker = useRef(selectedTicker);
  useEffect(() => {
    if (prevTicker.current && !selectedTicker) {
      const y = stockScroll.current;
      requestAnimationFrame(() => window.scrollTo(0, y));
    }
    prevTicker.current = selectedTicker;
  }, [selectedTicker]);
  const setTab = useCallback((k: string) => {
    if (tickerFromHash()) window.history.replaceState(null, "", window.location.pathname + window.location.search);
    setSelectedTicker(null);
    setTabRaw(k);
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pos, setPos] = useState<Position[] | null>(null);
  const [qual, setQual] = useState<QualityItem[] | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [sold, setSold] = useState<Position[]>([]);
  const [wealth, setWealth] = useState<Wealth | null>(null);
  const [teses, setTeses] = useState<Theses | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisMap | null>(null);
  // Pages only render once the data has loaded (pos/qual/cfg set), so they get setters
  // typed for loaded state; the runtime functions are the same React setters.
  const setPosLoaded = setPos as SetState<Position[]>;
  const setQualLoaded = setQual as SetState<QualityItem[]>;
  const setCfgLoaded = setCfg as SetState<Config>;
  const cfgLoaded = cfg as Config;
  const [dirty, setDirty] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // ms=0 keeps the message until the next one.
  const notify = useCallback((message: string, ms = 6000) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = message && ms ? setTimeout(() => setToast(""), ms) : null;
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );
  const [rdy, setRdy] = useState(false);
  const [noData, setNoData] = useState(false);
  const _loaded = useRef(false);
  const _autoSaveSuspended = useRef(false);
  const _autoSaveRevision = useRef(0);
  const writeImportedBatch = useCallback((entries: [string, string][], removals: string[] = []) => {
    _autoSaveRevision.current++;
    _autoSaveSuspended.current = true;
    try {
      writeStorageBatch(entries, removals);
      _autoSaveSuspended.current = false;
    } catch (error) {
      _autoSaveSuspended.current = false;
      throw error;
    }
  }, []);
  useEffect(() => {
    (async () => {
      try {
        const storedPos = await dbg<(Position & { dv?: unknown })[]>("fp");
        const storedSold = await dbg<Position[]>("fs");
        const storedWealth = await dbg<Wealth>("fw");
        const storedTeses = await dbg<Theses>("ft");
        const storedAnalysis = await dbg<AnalysisMap>("fa");
        const storedQual = await dbg<(QualityItem & { yoc?: unknown })[]>("fq");
        const storedCfg = await dbg<Partial<Config>>("fc");
        const storedInc = await dbg<IncomeMap>("fi"); // legacy — income now lives on each position's own divByYear
        // If we have at least positions in storage, use stored data
        if (storedPos) {
          const mig: Record<string, string> = { MPW: "MPT" };
          let migratedPos: Position[] = storedPos.map((p) => {
            const { dv: _dv, ...rest } = mig[p.t] ? { ...p, t: mig[p.t], id: mig[p.t] } : p;
            return rest;
          });
          // One-time legacy migration: fold old separately-stored income (metrics.json's
          // former income{} object, persisted under IndexedDB key 'fi') into each
          // position's own divByYear field, now that dividend history lives on the
          // position itself — single source of truth instead of a parallel lookup
          // table that could (and did) drift out of sync with closed positions.
          // No-ops once a position already carries its own divByYear.
          if (storedInc) {
            const legacyIncome = normalizeIncomeKeys(storedInc) || {};
            migratedPos = migratedPos.map((p) => {
              if (p.divByYear) return p;
              const byYear = incomeByYear(legacyIncome, p.t);
              if (!byYear) return p;
              const filtered = Object.fromEntries(Object.entries(byYear).filter(([, v]) => v));
              if (!Object.keys(filtered).length) return p;
              return { ...p, divByYear: filtered, div: Object.values(filtered).reduce((s, v) => s + v, 0) };
            });
          }
          // Bonds stored before schema 3 kept their interest as dividends.
          setPos(migratedPos.map(moveBondInterest));
          setSold((storedSold || SOLD_DEFAULTS).map(moveBondInterest));
          if (storedWealth) setWealth(storedWealth);
          if (storedTeses) setTeses(normalizeTheses(storedTeses));
          if (storedAnalysis) setAnalysis(storedAnalysis);
          if (storedQual) {
            const cleanQual = storedQual.map((q) => {
              const clean = cleanQuality(q);
              return { ...clean, sc: calcScore(clean) };
            });
            setQual(cleanQual);
            if (cleanQual.some((_q, i) => Object.prototype.hasOwnProperty.call(storedQual[i] || {}, "yoc")))
              await dbs("fq", cleanQual);
          } else setQual([]);
          const mergedCfg: Config = storedCfg ? { ...DCFG, ...storedCfg } : DCFG;
          // Safety net: plain object spread doesn't deep-merge, so a stored config
          // with one of these nested lookup tables missing OR present-but-empty
          // ({}) would otherwise silently override DCFG's populated default —
          // e.g. whtByCountry emptied out made every country's WHT compute as 0%,
          // and etfTer emptied out made the "Custo TER" card show €0.00 — both
          // with no warning. Fall back to DCFG's version for any of them.
          (["whtByCountry", "posCountry", "etfTer"] as const).forEach((k) => {
            if (!mergedCfg[k] || Object.keys(mergedCfg[k]!).length === 0) {
              (mergedCfg as unknown as Record<string, unknown>)[k] = DCFG[k];
            }
          });
          setCfg(mergedCfg);
        } else {
          // No storage data — show import screen
          setCfg(DCFG);
          setNoData(true);
        }
        if (STORAGE_READ_ERRORS.length)
          notify(
            "Alguns dados guardados estavam ilegíveis (" +
              STORAGE_READ_ERRORS.join(", ") +
              ") e não foram carregados. Foi guardada uma cópia; importa o teu income-factory.json mais recente.",
            0,
          );
      } catch (err) {
        setCfg(DCFG);
        setNoData(true);
        notify(
          "Não foi possível carregar os dados guardados. Verifica o armazenamento antes de importar dados novos.",
          0,
        );
      } finally {
        _loaded.current = true;
        setRdy(true);
      }
    })();
  }, []);
  // Income is derived from pos+sold's divByYear — no longer separately imported/
  // persisted state. Single source of truth: dividend history lives on the
  // position itself (open or closed), matching how closed positions already
  // worked, instead of a parallel metrics.json income{} lookup table that had
  // to be manually kept in sync (and didn't get carried over correctly when a
  // position closed — this is exactly the class of bug that motivated the merge).
  const income = useMemo(() => {
    const out: IncomeMap = {};
    [...(pos || []), ...(sold || [])].forEach((p) => {
      if (!p.divByYear) return;
      out[p.t] = { ...(out[p.t] || {}) };
      Object.entries(p.divByYear).forEach(([y, v]) => {
        out[p.t][y] = (out[p.t][y] || 0) + (v || 0);
      });
    });
    return attachIncomeTickerLookup(out);
  }, [pos, sold]);
  // Split auto-save into per-state effects — only writes the store that actually changed
  useEffect(() => {
    if (!_loaded.current || _autoSaveSuspended.current || !pos) return;
    setDirty(true);
    const revision = _autoSaveRevision.current;
    const t = setTimeout(() => {
      if (!_autoSaveSuspended.current && revision === _autoSaveRevision.current)
        dbs("fp", pos)
          .then(() => setDirty(false))
          .catch((e) => console.error("autosave positions failed", e));
    }, 800);
    return () => clearTimeout(t);
  }, [pos]);
  useEffect(() => {
    if (!_loaded.current || _autoSaveSuspended.current || !qual) return;
    setDirty(true);
    const revision = _autoSaveRevision.current;
    const t = setTimeout(() => {
      if (!_autoSaveSuspended.current && revision === _autoSaveRevision.current)
        dbs("fq", qual)
          .then(() => setDirty(false))
          .catch((e) => console.error("autosave metrics failed", e));
    }, 800);
    return () => clearTimeout(t);
  }, [qual]);
  useEffect(() => {
    if (!_loaded.current || _autoSaveSuspended.current || !cfg) return;
    setDirty(true);
    const revision = _autoSaveRevision.current;
    const t = setTimeout(() => {
      if (!_autoSaveSuspended.current && revision === _autoSaveRevision.current)
        dbs("fc", cfg)
          .then(() => setDirty(false))
          .catch((e) => console.error("autosave config failed", e));
    }, 800);
    return () => clearTimeout(t);
  }, [cfg]);
  useEffect(() => {
    if (!_loaded.current || _autoSaveSuspended.current) return;
    setDirty(true);
    const revision = _autoSaveRevision.current;
    const t = setTimeout(() => {
      if (!_autoSaveSuspended.current && revision === _autoSaveRevision.current)
        dbs("fs", sold || [])
          .then(() => setDirty(false))
          .catch((e) => console.error("autosave sold positions failed", e));
    }, 800);
    return () => clearTimeout(t);
  }, [sold]);
  useEffect(() => {
    if (!_loaded.current || _autoSaveSuspended.current || !wealth) return;
    setDirty(true);
    const revision = _autoSaveRevision.current;
    const t = setTimeout(() => {
      if (!_autoSaveSuspended.current && revision === _autoSaveRevision.current)
        dbs("fw", wealth)
          .then(() => setDirty(false))
          .catch((e) => console.error("autosave wealth failed", e));
    }, 800);
    return () => clearTimeout(t);
  }, [wealth]);
  useEffect(() => {
    if (!_loaded.current || _autoSaveSuspended.current || !teses) return;
    setDirty(true);
    const revision = _autoSaveRevision.current;
    const t = setTimeout(() => {
      if (!_autoSaveSuspended.current && revision === _autoSaveRevision.current)
        dbs("ft", teses)
          .then(() => setDirty(false))
          .catch((e) => console.error("autosave theses failed", e));
    }, 800);
    return () => clearTimeout(t);
  }, [teses]);
  useEffect(() => {
    if (!_loaded.current || _autoSaveSuspended.current || !analysis) return;
    setDirty(true);
    const revision = _autoSaveRevision.current;
    const t = setTimeout(() => {
      if (!_autoSaveSuspended.current && revision === _autoSaveRevision.current)
        dbs("fa", analysis)
          .then(() => setDirty(false))
          .catch((e) => console.error("autosave analysis failed", e));
    }, 800);
    return () => clearTimeout(t);
  }, [analysis]);
  // Warn user if they try to close/refresh the tab with unsaved changes
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirty) return;
      e.preventDefault();
      e.returnValue = "You have unsaved changes. Are you sure you want to leave?";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  // Benchmarks (S&P 500 / MSCI World) refresh themselves in the background once a month has
  // closed since the last data, at most one attempt per day, when an Alpha Vantage key exists.
  const benchTried = useRef(false);
  useEffect(() => {
    if (!rdy || !cfg || benchTried.current) return;
    const today = new Date().toISOString().slice(0, 10);
    const key = readPriceKey("alphavantage");
    if (!key || !benchmarksStale(cfg.benchmarkCache, today) || cfg.benchmarkCheckedAt === today) return;
    benchTried.current = true;
    setCfgLoaded((c) => ({ ...c, benchmarkCheckedAt: today }));
    fetchBenchmarkCache(cfg.benchmarkCache, key)
      .then((next) => {
        setCfgLoaded((c) => ({ ...c, benchmarkCache: next }));
        notify("Benchmarks S&P 500 e MSCI World actualizados (dados até " + next.asOf + ").");
      })
      .catch((e) => console.error("automatic benchmark refresh failed", e));
  }, [rdy, cfg, notify]);
  // Fundamentals refresh themselves from Finnhub (free plan, US listings) once per session,
  // only for tickers that are due: metrics older than a month, or a new annual report expected.
  // Requests go one at a time, ~1 s apart (Finnhub allows 60 a minute); a rate-limit or key
  // error stops the run. Results go to cfg.fetchedFundamentals, never into the thesis.
  const fundTried = useRef(false);
  const fetchedRef = useRef<Config["fetchedFundamentals"]>(undefined);
  fetchedRef.current = cfg?.fetchedFundamentals;
  useEffect(() => {
    if (!rdy || !cfg || !pos || fundTried.current) return;
    const key = readPriceKey("finnhub");
    if (!key) return;
    const today = new Date().toISOString().slice(0, 10);
    const due = fetchableTickers(pos, cfg).filter((x) => fetchDue(cfg.fetchedFundamentals?.[x.t], today));
    if (!due.length) return;
    fundTried.current = true;
    (async () => {
      let done = 0;
      for (const { t, symbol } of due) {
        let res;
        try {
          res = await fetchFinnhubAll(symbol, key, 1100);
        } catch (e) {
          console.error("automatic fundamentals refresh stopped", e);
          break;
        }
        const next = buildFetched(res.metric, res.reported, res.earnings, fetchedRef.current?.[t], today);
        setCfgLoaded((c) => ({ ...c, fetchedFundamentals: { ...(c.fetchedFundamentals || {}), [t]: next } }));
        setTeses((prev) => (prev?.[t] ? { ...prev, [t]: stripFetchedCopies(prev[t], next) as Thesis } : prev));
        done++;
        await new Promise((r) => setTimeout(r, 1100));
      }
      if (done) notify("Fundamentais actualizados pelo Finnhub: " + done + (done === 1 ? " acção." : " acções."));
    })();
  }, [rdy, cfg, pos, notify]);
  // Notify user when browser storage rejects any app write.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ quotaExceeded?: boolean } | null>).detail;
      const quotaExceeded = !!(detail && detail.quotaExceeded);
      notify(
        quotaExceeded
          ? "Espaço do browser esgotado — exporta o income-factory.json em Config para não perder dados!"
          : "Não foi possível guardar os dados no navegador. Exporta o income-factory.json em Config e verifica o espaço disponível.",
      );
    };
    window.addEventListener("storage-write-failed", handler);
    return () => window.removeEventListener("storage-write-failed", handler);
  }, []);
  const handleReset = useCallback(async () => {
    _autoSaveRevision.current++;
    _autoSaveSuspended.current = true;
    try {
      removeStorageBatch([
        "if_fp",
        "if_fq",
        "if_fc",
        "if_fi",
        "if_fs",
        "if_ft",
        "if_fa",
        "if_fw",
        "if_vh",
        ...Object.keys(PRICE_PROVIDERS).map((id) => PRICE_KEY_PREFIX + id),
      ]);
    } catch (e) {
      _autoSaveSuspended.current = false;
      console.error("reset storage failed", e);
      notify("Não foi possível concluir a eliminação dos dados. Recarrega a aplicação antes de continuar.");
      return;
    }
    // Reset all state — show the noData welcome screen
    setPos(null);
    setQual(null);
    setCfg(DCFG);
    setSold([]);
    setWealth(null);
    setTeses(null);
    setAnalysis(null);
    setDirty(false);
    setTab("dashboard");
    setNoData(true);
    notify("Dados apagados — importa o teu income-factory.json para continuar");
  }, []);
  // ── Data file import / export (income-factory.json) ──────────────────────
  const readValuations = () => {
    const raw = localStorage.getItem("if_vh");
    return validateValuationHistory(raw === null ? [] : JSON.parse(raw));
  };
  // The data file as it stands now (Export and the file link write the same thing).
  const currentDataFile = useCallback(() => {
    const priceKeys = cfg?.exportPriceKeys
      ? Object.fromEntries(Object.keys(PRICE_PROVIDERS).map((id) => [id, readPriceKey(id)]))
      : null;
    return {
      priceKeys,
      data: buildDataFile({
        pos: pos || [],
        sold,
        qual: qual || [],
        cfg,
        wealth,
        teses,
        analysis,
        valuations: readValuations(),
        priceKeys,
      }),
    };
  }, [pos, sold, qual, cfg, wealth, teses, analysis]);
  // ── Link to a file on disk (Chrome/Edge on a computer): every change is written there ──
  const fileHandle = useRef<WritableHandle | null>(null);
  const [fileLink, setFileLink] = useState<FileLink | null>(null);
  useEffect(() => {
    if (!rdy) return;
    loadFileHandle().then(async (h) => {
      if (!h) return;
      fileHandle.current = h;
      const p = await filePermission(h, false).catch(() => "prompt" as const);
      setFileLink({ name: h.name, state: p === "granted" ? "on" : "paused" });
    });
  }, [rdy]);
  const fileState = fileLink?.state;
  useEffect(() => {
    const h = fileHandle.current;
    if (!rdy || fileState !== "on" || !h) return;
    const t = setTimeout(() => {
      writeDataFile(h, currentDataFile().data)
        .then(() => setFileLink((f) => f && { ...f, savedAt: new Date().toTimeString().slice(0, 5), error: undefined }))
        .catch((e) => {
          console.error("file autosave failed", e);
          const lost = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
          setFileLink((f) => f && { ...f, state: lost ? "paused" : "error", error: errMessage(e) });
        });
    }, 1500);
    return () => clearTimeout(t);
  }, [rdy, fileState, currentDataFile]);
  const linkFile = useCallback(async () => {
    try {
      const h = await pickDataFile("income-factory.json");
      fileHandle.current = h;
      await storeFileHandle(h).catch((e) => console.error("could not keep the file link", e));
      setFileLink({ name: h.name, state: "on" });
      notify("A gravar em " + h.name + ": cada alteração passa a ir directamente para o ficheiro.");
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) notify("Não foi possível ligar ao ficheiro: " + errMessage(e));
    }
  }, [notify]);
  const resumeFile = useCallback(async () => {
    const h = fileHandle.current;
    if (!h) return;
    const p = await filePermission(h, true).catch(() => "denied" as const);
    setFileLink({ name: h.name, state: p === "granted" ? "on" : "paused" });
  }, []);
  const unlinkFile = useCallback(async () => {
    fileHandle.current = null;
    setFileLink(null);
    await storeFileHandle(null).catch(() => undefined);
  }, []);
  const exportData = useCallback(() => {
    const done = (message: string) => notify(message);
    try {
      const filename = "income-factory_" + new Date().toISOString().slice(0, 10) + ".json";
      const { data, priceKeys } = currentDataFile();
      saveJsonFile(data, filename).then((result) => {
        if (result === "cancelled") done("Exportação cancelada.");
        else
          done(
            filename +
              " " +
              (result === "shared" ? "partilhado" : "exportado") +
              ". Guarda este ficheiro fora do browser" +
              (priceKeys && Object.values(priceKeys).some(Boolean)
                ? " e não o partilhes: inclui as tuas chaves API."
                : "."),
          );
      });
    } catch (error) {
      console.error("data export failed", error);
      done("Não foi possível exportar os dados: " + errMessage(error));
    }
  }, [currentDataFile, notify]);
  const importData = useCallback(() => {
    openFilesPicker(".json,application/json", async (files) => {
      try {
        const results: DataFileRead[] = [];
        for (const file of files) {
          let json: unknown;
          try {
            json = JSON.parse(await file.text());
          } catch {
            throw new Error(`${file.name} não é JSON válido.`);
          }
          results.push(readDataFile(json, file.name));
        }
        const { full, data } = combineDataFiles(results);
        const d = full ? { ...emptyDataset(), ...data } : data;
        const entries: [string, string][] = [];
        let positions = d.positions;
        if (d.legacyIncome) {
          positions = mergeLegacyIncome(positions !== undefined ? positions : pos || [], d.legacyIncome);
        }
        let keptPrices = 0;
        if (positions !== undefined) {
          const r = keepNewerPrices(positions, pos);
          positions = r.positions;
          keptPrices += r.kept;
        }
        const quality =
          d.quality &&
          d.quality.map((item) => {
            const clean = cleanQuality(item);
            return { ...clean, sc: calcScore(clean) };
          });
        let config: Config | null | undefined = d.config && normalizeConfig(d.config);
        if (config) {
          const r = keepNewerConfigPrices(config, cfg);
          config = r.config;
          keptPrices += r.kept;
        }
        if (positions !== undefined) entries.push(["if_fp", JSON.stringify(positions)]);
        if (d.sold !== undefined) entries.push(["if_fs", JSON.stringify(d.sold)]);
        if (quality) entries.push(["if_fq", JSON.stringify(quality)]);
        if (config) entries.push(["if_fc", JSON.stringify(config)]);
        if (d.wealth !== undefined) entries.push(["if_fw", JSON.stringify(d.wealth)]);
        if (d.theses !== undefined) entries.push(["if_ft", JSON.stringify(d.theses)]);
        if (d.analysis !== undefined) entries.push(["if_fa", JSON.stringify(d.analysis)]);
        if (d.valuations !== undefined) entries.push(["if_vh", JSON.stringify(d.valuations)]);
        if (!entries.length) throw new Error("Nenhum dado encontrado.");
        writeImportedBatch(entries, full ? ["if_fi"] : []);
        const restoredKeys = d.priceKeys ? Object.entries(d.priceKeys) : [];
        restoredKeys.forEach(([id, key]) => writePriceKey(id, key));
        if (restoredKeys.length) window.dispatchEvent(new Event("price-keys-changed"));
        if (positions !== undefined) setPos(positions);
        if (d.sold !== undefined) setSold(d.sold);
        if (quality) setQual(quality);
        if (config) setCfg(config);
        if (d.wealth !== undefined) setWealth(d.wealth);
        if (d.theses !== undefined) setTeses(d.theses);
        if (d.analysis !== undefined) setAnalysis(d.analysis);
        setNoData(false);
        const nActive = (positions || pos || []).length,
          nSold = (d.sold || sold || []).length;
        notify(
          (full ? "Dados importados" : "Ficheiros antigos importados") +
            ` — ${nActive} activas · ${nSold} fechadas.` +
            (keptPrices
              ? ` ${keptPrices} preço${keptPrices === 1 ? "" : "s"} mais recente${keptPrices === 1 ? "" : "s"} da app mantido${keptPrices === 1 ? "" : "s"}.`
              : "") +
            (restoredKeys.length
              ? ` ${restoredKeys.length} chave${restoredKeys.length === 1 ? "" : "s"} API restaurada${restoredKeys.length === 1 ? "" : "s"}.`
              : "") +
            (full ? "" : " Exporta agora para criar o teu income-factory.json."),
        );
      } catch (error) {
        console.error("data import failed", error);
        notify("Dados não importados: " + errMessage(error));
      }
    });
  }, [pos, sold, cfg]);
  const exportCSV = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    const qm = buildQualMap(qual || []);
    const tv = (pos || []).reduce((s, p) => s + cx(p, getQual(qm, p.t)?.dy).val, 0);
    const row = (...vals: unknown[]) => vals.map(csvEscapeCell).join(",");
    const pct = (v: number | null | undefined) => (v != null ? ((v || 0) * 100).toFixed(2) : "");
    const sep = ["", "", ""];
    const wData: Wealth = wealth || {};
    // ── Sheet 1: Active Positions ──────────────────────────────────────────
    const posHeaders = row(
      "Ticker",
      "Company",
      "Country",
      "Sector",
      "Category",
      "Qty",
      "Avg Price",
      "Curr Price",
      "Cost",
      "Value",
      "P&L",
      "P&L%",
      "Weight%",
      "Yield%",
      "YoC%",
      "Est Annual Income",
    );
    const posRows = (pos || []).map((p) => {
      const c = cx(p, getQual(qm, p.t)?.dy);
      const q: Partial<QualityItem> = getQual(qm, p.t) || {};
      const estInc = q.dy != null && q.dy > 0 && p.n > 0 && p.cv > 0 ? q.dy * p.n * p.cv : c.inc;
      return row(
        p.t,
        p.name || p.t,
        p.country || "",
        p.sec || "",
        p.cat,
        p.n,
        getAv(p),
        p.cv,
        c.cost.toFixed(2),
        c.val.toFixed(2),
        c.pl.toFixed(2),
        (c.plp * 100).toFixed(2),
        (tv > 0 ? (c.val / tv) * 100 : 0).toFixed(2),
        pct(q.dy),
        pct(c.yoc > 0 ? c.yoc : null),
        estInc.toFixed(2),
      );
    });
    // ── Sheet 2: Sold Positions ────────────────────────────────────────────
    const soldYears = [...new Set((sold || []).flatMap((p) => Object.keys(p.divByYear || {})))].sort();
    const soldHeaders = row(
      "Ticker",
      "Name",
      "Country",
      "Category",
      "Qty",
      "Avg Buy",
      "Sell Price",
      "Cost",
      "Proceeds",
      "Sell Fees",
      "P&L",
      "P&L%",
      "Dividends Total",
      ...soldYears.map((y) => "Div " + y),
      "Total Return",
      "Entry",
      "Exit",
      "Duration(days)",
      "Note",
    );
    const soldRows = (sold || []).map((p) => {
      const summary = getSoldSummary(p);
      const av = summary.quantity > 0 ? summary.costBasis / summary.quantity : getAv(p);
      const cost = summary.costBasis,
        proceeds = summary.proceeds,
        pl = summary.pl,
        plp = cost > 0 ? pl / cost : 0;
      const divTotal = getSoldDivTotal(p);
      const totalRet = pl + divTotal;
      const days =
        summary.entryDate && summary.exitDate
          ? Math.round((new Date(summary.exitDate).getTime() - new Date(summary.entryDate).getTime()) / 86400000)
          : "";
      const divByYearVals = soldYears.map((y) => ((p.divByYear || {})[y] || 0).toFixed(2));
      return row(
        p.t,
        p.name || p.t,
        p.country || "",
        p.cat,
        summary.quantity,
        av,
        summary.averageSellPrice,
        cost.toFixed(2),
        proceeds.toFixed(2),
        summary.fees.toFixed(2),
        pl.toFixed(2),
        (plp * 100).toFixed(2),
        divTotal.toFixed(2),
        ...divByYearVals,
        totalRet.toFixed(2),
        summary.entryDate,
        summary.exitDate,
        days,
        p.note || "",
      );
    });
    // ── Sheet 3: Quality Metrics (full) ───────────────────────────────────
    const qualHeaders = row(
      "Ticker",
      "Yield%",
      "YoC%",
      "FCFPay%",
      "Buyback%",
      "ShrYield%",
      "DivGr1Y%",
      "DivGr3Y%",
      "DivGr5Y%",
      "DivGr10Y%",
      "EPS Growth%",
      "Debt/EBITDA",
      "ROIC%",
      "FCF%",
      "RevGr%",
      "OpMar%",
    );
    const posMap = buildPosMap<Position>(pos || []);
    const qualRows = (qual || []).map((q) => {
      const p = posMap[q.t] || posMap[normTicker(q.t)];
      const yoc = p && p.n > 0 && p.cv > 0 && (q.dy ?? 0) > 0 && getAv(p) > 0 ? cx(p, q.dy).yoc : null;
      return row(
        q.t,
        pct(q.dy),
        pct(yoc),
        pct(q.py),
        pct(q.buyback),
        pct((q.dy || 0) + (q.buyback || 0)),
        pct(q.g1),
        pct(q.g3),
        pct(q.g5),
        pct(q.g10),
        pct(q.eps),
        q.debt ?? "",
        pct(q.roic),
        pct(q.fcf),
        pct(q.revgr),
        pct(q.opmar),
      );
    });
    // ── Sheet 4: Income History (open positions) ───────────────────────────
    const incYears = Object.keys(
      Object.values(income || {})[0] || { 2026: 0, 2025: 0, 2024: 0, 2023: 0 },
    ).sort((a, b) => Number(b) - Number(a));
    const incHeaders = row("Ticker", ...incYears, "Total");
    const incRows = Object.entries(income || {}).map(([t, yrs]) => {
      const vals = incYears.map((y) => (yrs[y] || 0).toFixed(2));
      const tot = incYears.reduce((s, y) => s + (yrs[y] || 0), 0);
      return row(t, ...vals, tot.toFixed(2));
    });
    // ── Sheet 5: Sold Dividends by Year ───────────────────────────────────
    const soldDivYears = [...new Set((sold || []).flatMap((p) => Object.keys(p.divByYear || {})))].sort();
    const soldDivHeaders = row("Ticker", "Name", "Entry", "Exit", ...soldDivYears, "Total");
    const soldDivRows = (sold || [])
      .filter((p) => p.divByYear)
      .map((p) => {
        const byYear = p.divByYear || {};
        const tot = Object.values(byYear).reduce((s, v) => s + (v || 0), 0);
        return row(
          p.t,
          p.name || p.t,
          p.entry || "",
          p.exit || "",
          ...soldDivYears.map((y) => (byYear[y] ?? "").toString()),
          tot.toFixed(2),
        );
      });
    // ── Sheet 6: Config ────────────────────────────────────────────────────
    // Every reader below tolerates missing fields, so an empty object stands in for no config.
    const cfgData = (cfg || {}) as Config;
    const cfgRows = [
      row("Parameter", "Value"),
      row("Monthly Expenses (€) — total from expense items", monthlyExpensesTotal(cfgData)),
      row("Tax Rate (%)", (cfgData.taxRate || 0.28) * 100),
      row("Monthly Capital (€)", cfgData.monthlyCapital || 1200),
      row("Target Yield (%)", (cfgData.targetYield || 0.045) * 100),
      row("Div Growth (%)", (cfgData.divGrowth || 0.03) * 100),
      row("Portfolio Goal (€)", cfgData.portfolioGoal || 100000),
      row("FX EUR/USD", cfgData.fxEurUsd || 1.08),
    ];
    // Withholding tax rates by country (source of truth for all tax calcs)
    const whtHeaders = row("Country Flag", "Country", "Domestic WHT%", "Treaty WHT%", "Note");
    const whtRows = Object.entries(cfgData.whtByCountry || {}).map(([flag, w]) =>
      row(flag, w.name || "", pct(w.domestic), pct(w.treaty), w.note || ""),
    );
    // Ticker → Country mapping used for Anexo J grouping
    const posCountryHeaders = row("Ticker", "Country Flag");
    const posCountryRows = Object.entries(cfgData.posCountry || {}).map(([t, c]) => row(t, c));
    // ETF TER (annual expense ratio) used for the Custo TER card
    const etfTerHeaders = row("Ticker", "TER%");
    const etfTerRows = Object.entries(cfgData.etfTer || {}).map(([t, ter]) => row(t, pct(ter)));
    // ── Sheet 13: All Transactions (raw trade log) ─────────────────────────
    const txHeaders = row(
      "Date",
      "Type",
      "Ticker",
      "Name",
      "Qty",
      "Price",
      "Fee",
      "Total",
      "Currency",
      "Status",
      "Broker",
    );
    const txRowsRaw: {
      date: string;
      type: string;
      ticker: string;
      name: string;
      n: number;
      price: number;
      fee: number;
      total: number;
      sym: string;
      status: string;
      broker: string;
    }[] = [];
    [
      ...(pos || []).map((p) => ({ ...p, _source: "Activa" })),
      ...(sold || []).map((p) => ({ ...p, _source: "Fechada" })),
    ].forEach((p) => {
      const sym = currencySymbol(p.cat);
      (p.transactions || []).forEach((tx) => {
        txRowsRaw.push({
          date: tx.date || "",
          type: (tx.type || "buy") === "buy" ? "BUY" : "SELL",
          ticker: p.t,
          name: p.name || p.t,
          n: tx.n || 0,
          price: tx.price || 0,
          fee: tx.fee || 0,
          total: (tx.n || 0) * (tx.price || 0),
          sym,
          status: p._source,
          broker: typeof tx.broker === "string" ? tx.broker.trim() : "",
        });
      });
    });
    txRowsRaw.sort((a, b) => a.date.localeCompare(b.date));
    const txRows = txRowsRaw.map((r) =>
      row(
        r.date,
        r.type,
        r.ticker,
        r.name,
        r.n,
        r.price.toFixed(2),
        r.fee.toFixed(2),
        r.total.toFixed(2),
        r.sym,
        r.status,
        r.broker,
      ),
    );
    // ── Shared tax helpers (mirror TaxCalcPage's logic — single source of truth is cfg) ──
    const TAX_RATE_CFG = cfgData.taxRate || 0.28;
    const whtRateForCsv = (country: string) => whtRateForCountry(cfgData, country);
    const tickerCountryMap = (() => {
      const pc = cfgData.posCountry || {};
      const m: Record<string, string> = {};
      Object.entries(pc).forEach(([t, c]) => {
        m[normTicker(t)] = c;
        m[t] = c;
      });
      [...(pos || []), ...(sold || [])].forEach((p) => {
        if (p.country) {
          m[p.t] = p.country;
          m[normTicker(p.t)] = p.country;
        }
      });
      return m;
    })();
    // All capital-gains sale events across every year (mirrors TaxCalcPage's cgRows, year filter removed).
    // pl/tax are converted to EUR immediately so every downstream sheet (Tax by Year, Anexo J)
    // consumes the same already-converted values — avoids a currency-mixing bug where USD gains
    // would get grouped alongside EUR gains without conversion.
    const capitalGains = applyAnnualCapitalGainsTax(
      buildCapitalGainsEvents(pos, sold, makeFxLookup(cfgData).on, TAX_RATE_CFG),
    );
    const allCgRows = capitalGains.events.map((event) => ({
      ticker: event.ticker,
      date: event.date,
      pl: event.plEur,
      tax: event.taxEur,
    }));
    // All dividend events by ticker+year across every year (open + sold)
    const allDivRows: {
      ticker: string;
      country: string;
      year: string;
      grossEUR: number;
      withheld: number;
      taxLocal: number;
    }[] = [];
    const posMapCsv = buildPosMap<Position>(pos || []);
    Object.entries(income || {}).forEach(([ticker, byYear]) => {
      const p = posMapCsv[ticker] || posMapCsv[normTicker(ticker)];
      const isUSD = p?.cat === "USD";
      Object.entries(byYear).forEach(([y, gross]) => {
        if (!(gross > 0)) return;
        const grossEUR = isUSD ? gross / makeFxLookup(cfgData).avg(String(y)) : gross;
        const country = tickerCountryMap[ticker] || tickerCountryMap[normTicker(ticker)] || "🌐";
        const whtRate = whtRateForCsv(country);
        const netTaxRate = Math.max(0, TAX_RATE_CFG - whtRate);
        allDivRows.push({
          ticker,
          country,
          year: y,
          grossEUR,
          withheld: grossEUR * whtRate,
          taxLocal: grossEUR * netTaxRate,
        });
      });
    });
    (sold || []).forEach((p) => {
      const isUSD = p.cat === "USD";
      Object.entries(p.divByYear || {}).forEach(([y, gross]) => {
        if (!(gross > 0)) return;
        const grossEUR = isUSD ? gross / makeFxLookup(cfgData).avg(String(y)) : gross;
        const country = tickerCountryMap[p.t] || p.country || "🌐";
        const whtRate = whtRateForCsv(country);
        const netTaxRate = Math.max(0, TAX_RATE_CFG - whtRate);
        allDivRows.push({
          ticker: p.t,
          country,
          year: y,
          grossEUR,
          withheld: grossEUR * whtRate,
          taxLocal: grossEUR * netTaxRate,
        });
      });
    });
    // ── Sheet 14: Tax by Year (mirrors "Imposto Pago por Ano" chart, all years) ──
    const taxYearsSet = new Set<string>();
    (sold || []).forEach((p) => {
      if (p.exit) taxYearsSet.add(p.exit.slice(0, 4));
      (p.transactions || [])
        .filter((tx) => tx.type === "sell" && tx.date)
        .forEach((tx) => taxYearsSet.add(tx.date!.slice(0, 4)));
      Object.entries(p.divByYear || {}).forEach(([y, v]) => {
        if (v > 0) taxYearsSet.add(y);
      });
    });
    (pos || []).forEach((p) =>
      (p.transactions || [])
        .filter((tx) => tx.type === "sell" && tx.date)
        .forEach((tx) => taxYearsSet.add(tx.date.slice(0, 4))),
    );
    Object.values(income || {}).forEach((byTicker) =>
      Object.keys(byTicker).forEach((y) => {
        if (byTicker[y] > 0) taxYearsSet.add(y);
      }),
    );
    let taxYearsArr = [...taxYearsSet].sort((a, b) => Number(b) - Number(a));
    if (!taxYearsArr.length) taxYearsArr = [String(CUR_YEAR)];
    const dataStartYear = Math.min(
      ...[...(pos || []), ...(sold || [])].flatMap((p) =>
        (p.transactions || []).map((t) => parseInt(t.date?.slice(0, 4) || "9999")),
      ),
      ...Object.values(income || {}).flatMap((yr) => Object.keys(yr).map(Number)),
      CUR_YEAR,
    );
    const TAX_YEARS = taxYearsArr.filter((y) => Number(y) >= Math.max(2020, dataStartYear));
    const taxByYearHeaders = row(
      "Year",
      "Div Gross",
      "Div WHT Paid",
      "Div IRS",
      "Juros Gross",
      "Juros IRS",
      "Capital Gains (net)",
      "Capital Gains IRS",
      "Total Income",
      "Total IRS",
      "Total Tax (WHT+IRS)",
    );
    const taxByYearRows = TAX_YEARS.map((y) => {
      let whtPaid = 0,
        irsDiv = 0,
        totalDiv = 0,
        totalJuros = 0,
        irsJuros = 0,
        totalGains = 0;
      const ys = String(y);
      allDivRows
        .filter((r) => r.year === ys)
        .forEach((r) => {
          totalDiv += r.grossEUR;
          whtPaid += r.withheld;
          irsDiv += r.taxLocal;
        });
      (wData.juros || []).forEach((r) => {
        const j = Number(r[ys]) || 0;
        if (j) {
          totalJuros += j;
          irsJuros += j * TAX_RATE_CFG;
        }
      });
      (wData.aforro || []).forEach((r) => {
        const j = Number((r as unknown as Record<string, unknown>)[ys]) || 0;
        if (j) {
          totalJuros += j;
          irsJuros += j * TAX_RATE_CFG;
        }
      });
      allCgRows
        .filter((r) => r.date.startsWith(ys))
        .forEach((r) => {
          totalGains += r.pl > 0 ? r.pl : 0;
        });
      const irsGains = capitalGains.taxByYear[ys] || 0;
      const totalIrs = irsDiv + irsJuros + irsGains;
      const totalTax = whtPaid + totalIrs;
      const totalIncome = totalDiv + totalJuros + totalGains;
      return row(
        y,
        totalDiv.toFixed(2),
        whtPaid.toFixed(2),
        irsDiv.toFixed(2),
        totalJuros.toFixed(2),
        irsJuros.toFixed(2),
        totalGains.toFixed(2),
        irsGains.toFixed(2),
        totalIncome.toFixed(2),
        totalIrs.toFixed(2),
        totalTax.toFixed(2),
      );
    });
    // ── Sheet 15: Tax by Country — Anexo J (Quadro 8 dividends + Quadro 9 capital gains, all years) ──
    const anexoMap: Record<
      string,
      {
        year: string;
        country: string;
        cgGain: number;
        cgLoss: number;
        cgTax: number;
        cgCount: number;
        divGross: number;
        divWithheld: number;
        divTaxLocal: number;
        divCount: number;
      }
    > = {};
    const anexoKey = (y: string, c: string) => y + "|" + c;
    allCgRows.forEach((r) => {
      const year = r.date.slice(0, 4);
      const country = tickerCountryMap[r.ticker] || tickerCountryMap[normTicker(r.ticker)] || "🌐";
      const k = anexoKey(year, country);
      if (!anexoMap[k])
        anexoMap[k] = {
          year,
          country,
          cgGain: 0,
          cgLoss: 0,
          cgTax: 0,
          cgCount: 0,
          divGross: 0,
          divWithheld: 0,
          divTaxLocal: 0,
          divCount: 0,
        };
      if (r.pl > 0) anexoMap[k].cgGain += r.pl;
      else anexoMap[k].cgLoss += r.pl;
      anexoMap[k].cgTax += r.tax;
      anexoMap[k].cgCount++;
    });
    allDivRows.forEach((r) => {
      const k = anexoKey(r.year, r.country);
      if (!anexoMap[k])
        anexoMap[k] = {
          year: r.year,
          country: r.country,
          cgGain: 0,
          cgLoss: 0,
          cgTax: 0,
          cgCount: 0,
          divGross: 0,
          divWithheld: 0,
          divTaxLocal: 0,
          divCount: 0,
        };
      anexoMap[k].divGross += r.grossEUR;
      anexoMap[k].divWithheld += r.withheld;
      anexoMap[k].divTaxLocal += r.taxLocal;
      anexoMap[k].divCount++;
    });
    const anexoHeaders = row(
      "Year",
      "Country Flag",
      "CG Gain",
      "CG Loss",
      "CG Tax (Quadro 9)",
      "CG Sale Events",
      "Div Gross",
      "Div WHT Withheld",
      "Div IRS Local (Quadro 8)",
      "Div Events",
    );
    const anexoRows = Object.values(anexoMap)
      .sort((a, b) => Number(b.year) - Number(a.year) || a.country.localeCompare(b.country))
      .map((r) =>
        row(
          r.year,
          r.country,
          r.cgGain.toFixed(2),
          r.cgLoss.toFixed(2),
          r.cgTax.toFixed(2),
          r.cgCount,
          r.divGross.toFixed(2),
          r.divWithheld.toFixed(2),
          r.divTaxLocal.toFixed(2),
          r.divCount,
        ),
      );
    // ── Sheet 7: Wealth — PPR ─────────────────────────────────────────────
    const pprHeaders = row(
      "Produto",
      "Owner",
      "Valor Investido",
      "Ganhos Brutos",
      "Valor Actual",
      "Retorno%",
    );
    const pprRows = (wData.ppr || []).map((r) =>
      row(
        r.produto,
        r.owner,
        r.valorInvestido ?? "",
        r.ganhosBrutos ?? "",
        r.ganhosBrutos != null && r.valorInvestido != null
          ? (r.valorInvestido + r.ganhosBrutos).toFixed(2)
          : "",
        r.ganhosBrutos != null && r.valorInvestido ? pct(r.ganhosBrutos / r.valorInvestido) : "",
      ),
    );
    // ── Sheet 8: Wealth — Aforro ──────────────────────────────────────────
    const aforroHeaders = row("Owner", "Série", "Investimento", "Juros", "Valor Actual", "Retorno%");
    const aforroRows = (wData.aforro || []).map((r) =>
      row(
        r.owner,
        r.serie,
        r.investimento ?? "",
        r.juros ?? "",
        r.investimento != null && r.juros != null ? (r.investimento + r.juros).toFixed(2) : "",
        r.investimento && r.juros != null ? pct(r.juros / r.investimento) : "",
      ),
    );
    // ── Sheet 9: Wealth — Depósitos ───────────────────────────────────────
    const depHeaders = row(
      "Investidor",
      "Plataforma",
      "Valor",
      "Taxa%",
      "Rend. Estimado",
      "Status",
      "Data Início",
      "End Date",
    );
    const depRows = (wData.depositos || []).map((r) => {
      let interest = 0;
      if (r.netProfit != null) {
        interest = r.netProfit;
      } else if (r.valor && r.rate) {
        if (r.dataInicio) {
          const days = (Date.now() - new Date(r.dataInicio).getTime()) / (1000 * 60 * 60 * 24);
          interest = r.valor * r.rate * (days / 365);
        } else {
          interest = r.valor * r.rate;
        }
      }
      return row(
        r.investidor,
        r.plataforma,
        r.valor ?? "",
        r.rate != null ? (r.rate * 100).toFixed(2) : "",
        interest.toFixed(2),
        r.status || "",
        r.dataInicio || "",
        r.endDate || "",
      );
    });
    // ── Sheet 10: Wealth — Juros ──────────────────────────────────────────
    const jYears = DATA_YEARS;
    const jurosHeaders = row("Plataforma", "Investidor", "Valor", "Taxa%", ...jYears, "Total");
    const jurosRows = (wData.juros || []).map((r) => {
      const tot = jYears.reduce((s, y) => s + (Number(r[y]) || 0), 0);
      return row(
        r.plataforma,
        r.investidor,
        r.valor ?? "",
        r.rate != null ? (r.rate * 100).toFixed(2) : "",
        ...jYears.map((y) => (r[y] ?? "").toString()),
        tot.toFixed(2),
      );
    });
    // ── Sheet 11: Wealth — investments outside the portfolio (one block per owner) ──
    const ciHeaders = row(
      "Ticker",
      "Valor Investido",
      "Preço Compra",
      "Data Compra",
      "Curr Price",
      "Valor Actual",
      "P&L",
      "P&L%",
    );
    const ciBlocks = wealthInvestments(wData).flatMap((w) => [
      "=== 14. WEALTH — " + w.label.toUpperCase() + " ===",
      ciHeaders,
      ...investmentsOf(wData, w.key).map((r) => {
        const currPrice = referencePrice(r.ticker, pos, cfg)?.cv;
        const units = r.precoCompra && r.valorInvestido ? r.valorInvestido / r.precoCompra : null;
        const valorActual = units && currPrice ? units * currPrice : null;
        const pl = valorActual != null ? valorActual - r.valorInvestido : null;
        const plp = pl != null && r.valorInvestido ? pl / r.valorInvestido : null;
        return row(
          r.ticker,
          r.valorInvestido ?? "",
          r.precoCompra ?? "",
          r.dataCompra || "",
          currPrice ?? "",
          valorActual != null ? valorActual.toFixed(2) : "",
          pl != null ? pl.toFixed(2) : "",
          plp != null ? pct(plp) : "",
        );
      }),
      "",
    ]);
    // ── Sheet 12: Net Worth Summary per Owner ─────────────────────────────
    const nwHeaders = row("Owner", "Asset Type", "Name", "Investido", "Valor Actual", "Ganho", "Retorno%");
    const nwRows: string[] = [];
    const portOwner = portfolioLabel(cfg);
    const owners = [...new Set([...Object.keys(wData.owners || {}), portOwner])];
    owners.forEach((owner) => {
      // Main portfolio (its owner is set in Config)
      if (owner === portOwner) {
        const v = (pos || []).reduce((s, p) => s + (p.n || 0) * (p.cv || 0), 0);
        const c = (pos || []).reduce((s, p) => s + (p.n || 0) * getAv(p), 0);
        nwRows.push(
          row(owner, "Portfolio", "Folio", c.toFixed(2), v.toFixed(2), (v - c).toFixed(2), pct((v - c) / c)),
        );
      }
      // PPR
      (wData.ppr || [])
        .filter((r) => r.owner === owner)
        .forEach((r) => {
          const v = (r.valorInvestido || 0) + (r.ganhosBrutos || 0);
          nwRows.push(
            row(
              owner,
              "PPR",
              r.produto,
              r.valorInvestido ?? "",
              v.toFixed(2),
              r.ganhosBrutos ?? "",
              r.ganhosBrutos && r.valorInvestido ? pct(r.ganhosBrutos / r.valorInvestido) : "",
            ),
          );
        });
      // Aforro
      (wData.aforro || [])
        .filter((r) => r.owner === owner)
        .forEach((r) => {
          const v = (r.investimento || 0) + (r.juros || 0);
          nwRows.push(
            row(
              owner,
              "Aforro",
              "Série " + r.serie,
              r.investimento ?? "",
              v.toFixed(2),
              r.juros ?? "",
              r.juros && r.investimento ? pct(r.juros / r.investimento) : "",
            ),
          );
        });
      // Depósitos
      (wData.depositos || [])
        .filter((r) => r.investidor === owner)
        .forEach((r) => {
          let interest = r.netProfit != null ? r.netProfit : r.valor && r.rate ? r.valor * r.rate : 0;
          nwRows.push(
            row(
              owner,
              "Depósito",
              r.plataforma,
              r.valor ?? "",
              (r.valor + interest).toFixed(2),
              interest.toFixed(2),
              r.valor ? pct(interest / r.valor) : "",
            ),
          );
        });
      // Juros
      (wData.juros || [])
        .filter((r) => r.investidor === owner)
        .forEach((r) => {
          nwRows.push(row(owner, "Juros", r.plataforma, r.valor ?? "", r.valor ?? "", "0", "0.00"));
        });
      // Investments outside the portfolio
      wealthInvestments(wData)
        .filter((w) => w.owner === owner)
        .forEach((w) => {
          investmentsOf(wData, w.key).forEach((r) => {
            const va = investmentLot(r, pos, cfg).value;
            const pl = va - (r.valorInvestido || 0);
            nwRows.push(
              row(
                owner,
                "Investimentos",
                r.ticker,
                r.valorInvestido ?? "",
                va.toFixed(2),
                pl.toFixed(2),
                r.valorInvestido ? pct(pl / r.valorInvestido) : "",
              ),
            );
          });
        });
    });
    // ── Combine all sheets ─────────────────────────────────────────────────
    const lines = [
      "=== 1. ACTIVE POSITIONS ===",
      posHeaders,
      ...posRows,
      ...sep,
      "=== 2. SOLD POSITIONS ===",
      soldHeaders,
      ...soldRows,
      ...sep,
      "=== 3. QUALITY METRICS ===",
      qualHeaders,
      ...qualRows,
      ...sep,
      "=== 4. INCOME HISTORY (OPEN) ===",
      incHeaders,
      ...incRows,
      ...sep,
      "=== 5. SOLD DIVIDENDS BY YEAR ===",
      soldDivHeaders,
      ...soldDivRows,
      ...sep,
      "=== 6. ALL TRANSACTIONS ===",
      txHeaders,
      ...txRows,
      ...sep,
      "=== 7. CONFIG ===",
      ...cfgRows,
      ...sep,
      "=== 7b. CONFIG — WHT BY COUNTRY ===",
      whtHeaders,
      ...whtRows,
      ...sep,
      "=== 7c. CONFIG — TICKER → COUNTRY ===",
      posCountryHeaders,
      ...posCountryRows,
      ...sep,
      "=== 7d. CONFIG — ETF TER ===",
      etfTerHeaders,
      ...etfTerRows,
      ...sep,
      "=== 8. TAX BY YEAR ===",
      taxByYearHeaders,
      ...taxByYearRows,
      ...sep,
      "=== 9. TAX BY COUNTRY — ANEXO J ===",
      anexoHeaders,
      ...anexoRows,
      ...sep,
      "=== 10. WEALTH — PPR ===",
      pprHeaders,
      ...pprRows,
      ...sep,
      "=== 11. WEALTH — AFORRO ===",
      aforroHeaders,
      ...aforroRows,
      ...sep,
      "=== 12. WEALTH — DEPOSITOS ===",
      depHeaders,
      ...depRows,
      ...sep,
      "=== 13. WEALTH — JUROS ===",
      jurosHeaders,
      ...jurosRows,
      ...sep,
      ...ciBlocks,
      ...sep,
      "=== 15. NET WORTH SUMMARY ===",
      nwHeaders,
      ...nwRows,
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "folio_full_" + today + ".csv";
    a.click();
    URL.revokeObjectURL(url);
    notify(
      "CSV exportado — 18 secções: posições, vendidas, métricas, rendimento, dividendos, transacções, config, tax por ano, tax por país (Anexo J), wealth, net worth",
    );
  }, [pos, sold, qual, income, cfg, wealth]);
  const safePos = useMemo(() => (pos || []).map((p) => enrich({ ...p, id: p.id || p.t })), [pos]);
  // Score inputs from the thesis data replace the hand-typed ones where available (lib/autoQuality).
  // The score reads the thesis numbers laid over the fetched fundamentals (cfg.fetchedFundamentals).
  const fetchedMap = cfg?.fetchedFundamentals;
  const safeQual = useMemo(() => applyAutoQuality(qual || [], effectiveTheses(teses, fetchedMap)), [qual, teses, fetchedMap]);
  const safeInc = income || {};
  const safeSold = sold || [];
  if (!rdy)
    return <div style={{ textAlign: "center", padding: 80, color: "var(--muted)" }}>A carregar...</div>;
  // ── No data screen ───────────────────────────────────────────────────────
  if (noData)
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--bg)",
          padding: 24,
        }}
      >
        <div style={{ maxWidth: 560, width: "100%" }}>
          <div style={{ textAlign: "center", marginBottom: 32 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>◈</div>
            <h2 className="text-[18px] font-bold text-slate-200 mb-2">income factory</h2>
            <p className="font-mono text-xs text-[var(--muted)]">
              Sem dados encontrados. Importa o teu ficheiro income-factory.json ou começa do zero.
            </p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="card-sm" style={{ textAlign: "center" }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: "var(--gold)", marginBottom: 4 }}>
                income-factory.json
              </div>
              <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 12, lineHeight: 1.5 }}>
                Um só ficheiro com posições, métricas, configuração, património, teses e histórico. Também
                aceita os ficheiros antigos (portfolio, metrics, config, wealth, teses): selecciona-os todos
                de uma vez.
              </div>
              <button className="btn-primary ml-0" onClick={importData}>
                Importar dados
              </button>
            </div>
            <div style={{ textAlign: "center", paddingTop: 8 }}>
              <button
                onClick={() => {
                  _autoSaveSuspended.current = false;
                  _loaded.current = true;
                  setPos([]);
                  setQual([]);
                  setSold([]);
                  setWealth(null);
                  setTeses(null);
                  setAnalysis(null);
                  setCfg(DCFG);
                  setNoData(false);
                }}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "var(--muted)",
                  fontSize: 13,
                  cursor: "pointer",
                  textDecoration: "underline",
                }}
              >
                Continuar sem dados (portfolio vazio)
              </button>
              <div
                style={{
                  fontSize: 12,
                  color: "var(--muted)",
                  marginTop: 12,
                  fontFamily: "var(--mono)",
                }}
              >
                {"Última release: " +
                  (([d, n]) => d.split("-").reverse().join("/") + (n ? " · #" + n : ""))(
                    (APP_RELEASE || "").split("."),
                  )}
              </div>
            </div>
          </div>
          {toast && <div className="toast">{toast}</div>}
        </div>
      </div>
    );
  const TABS = [
    ["dashboard", "Dashboard"],
    ["portfolio", "Holdings"],
    ["dividendos", "Dividends"],
    ["transactions", "Transactions"],
    ["analytics", "Analytics"],
    ["teses", "Teses"],
    ["analise", "Calculadoras"],
    ["patrimonio", "Net Worth"],
    ["taxcalc", "Tax"],
    ["config", "Config"],
  ];
  const pricesStale = (pos || []).some((p) => p.n > 0 && p.t && !isBond(p) && !priceFreshness(p).live);
  // Opens Config and asks the price panel to start fetching (it may not be mounted yet).
  const requestPriceUpdate = () => {
    window.__priceRunRequested = true;
    setTab("config");
    setMenuOpen(false);
    setTimeout(() => window.dispatchEvent(new Event("price-run-request")), 0);
  };
  return (
    <TickerCtx.Provider value={openTicker}>
      <div>
        <div className="bar">
          <div
            className="logo cursor-pointer"
            onClick={() => {
              setTab("dashboard");
              setMenuOpen(false);
            }}
          >
            ◈ income factory
          </div>
          <div className="tabs flex gap-1 overflow-x-auto scrollbar-hide">
            {TABS.map(([k, l]) => (
              <button key={k} className={"tab" + (tab === k ? " tab-on" : "")} onClick={() => setTab(k)}>
                {l}
              </button>
            ))}
          </div>
          <button
            className="btn-primary relative"
            onClick={requestPriceUpdate}
            title={
              pricesStale
                ? "Há preços desactualizados: pedir cotações online (revês e aplicas em Config)"
                : "Pedir cotações online (revês e aplicas em Config)"
            }
          >
            ↻ Cotações
            {pricesStale && (
              <span
                style={{
                  position: "absolute",
                  top: -3,
                  right: -3,
                  width: 8,
                  height: 8,
                  borderRadius: "50%",
                  background: "var(--tier-warn)",
                  border: "2px solid var(--surface)",
                }}
              />
            )}
          </button>
          <button
            className={"hamburger" + (menuOpen ? " open" : "")}
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Menu"
          >
            <span />
            <span />
            <span />
          </button>
        </div>
        <div className={"mobile-menu" + (menuOpen ? " open" : "")}>
          {TABS.map(([k, l]) => (
            <button
              key={k}
              className={"tab" + (tab === k ? " tab-on" : "")}
              onClick={() => {
                setTab(k);
                setMenuOpen(false);
              }}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="page">
          {selectedTicker ? (
            <PageErrorBoundary key={"t:" + selectedTicker} onDismiss={closeTicker}>
              <StockPage
                ticker={selectedTicker}
                pos={safePos}
                sold={safeSold}
                income={safeInc}
                qual={safeQual}
                cfg={cfgLoaded}
                teses={teses}
                setTeses={setTeses}
                setCfg={setCfgLoaded}
                onBack={closeTicker}
              />
            </PageErrorBoundary>
          ) : (
          <PageErrorBoundary key={tab} onExport={exportData}>
            {tab === "dashboard" && (
              <Dash
                pos={safePos}
                qual={safeQual}
                income={safeInc}
                sold={safeSold}
                cfg={cfgLoaded}
                setCfg={setCfgLoaded}
                wealth={wealth}
                analysis={analysis}
              />
            )}
            {tab === "portfolio" && (
              <Port
                pos={safePos}
                setPos={setPosLoaded}
                income={safeInc}
                qual={safeQual}
                setQual={setQualLoaded}
                cfg={cfgLoaded}
                sold={safeSold}
                setSold={setSold}
              />
            )}
            {tab === "transactions" && (
              <TransactionsPage
                cfg={cfgLoaded}
                pos={safePos}
                setPos={setPosLoaded}
                sold={safeSold}
                setSold={setSold}
                income={safeInc}
                qual={safeQual}
                setQual={setQualLoaded}
              />
            )}
            {tab === "config" && (
              <Conf
                wealth={wealth}
                cfg={cfgLoaded}
                setCfg={setCfgLoaded}
                pos={safePos}
                setPos={setPosLoaded}
                sold={safeSold}
                setSold={setSold}
                income={safeInc}
                qual={safeQual}
                setQual={setQualLoaded}
                onReset={handleReset}
                exportCSV={exportCSV}
                importData={importData}
                exportData={exportData}
                fileLink={fileLink}
                onLinkFile={linkFile}
                onResumeFile={resumeFile}
                onUnlinkFile={unlinkFile}
              />
            )}
            {tab === "dividendos" && (
              <DividendosPage
                pos={safePos}
                income={safeInc}
                qual={safeQual}
                sold={safeSold}
                cfg={cfgLoaded}
                teses={teses}
              />
            )}
            {tab === "analytics" && (
              <AnalyticsPage
                pos={safePos}
                qual={safeQual}
                income={safeInc}
                sold={safeSold}
                cfg={cfgLoaded}
                wealth={wealth}
                setCfg={setCfgLoaded}
              />
            )}
            {tab === "teses" && <TesesPage pos={safePos} teses={teses} qual={safeQual} setTeses={setTeses} analysis={analysis} cfg={cfg} setCfg={setCfgLoaded} />}
            {tab === "analise" && (
              <AnalysisPage
                pos={safePos}
                qual={safeQual}
                teses={teses}
                analysis={analysis}
                setAnalysis={setAnalysis}
              />
            )}
            {tab === "patrimonio" && <PatrimonioPage wealth={wealth} pos={safePos} cfg={cfgLoaded} />}
            {tab === "taxcalc" && (
              <TaxCalcPage
                pos={safePos}
                income={safeInc}
                qual={safeQual}
                sold={safeSold}
                cfg={cfgLoaded}
                wealth={wealth}
              />
            )}
          </PageErrorBoundary>
          )}
        </div>
        {toast && (
          <div className="toast" role="status" aria-live="polite">
            {toast}
          </div>
        )}
      </div>
    </TickerCtx.Provider>
  );
}
