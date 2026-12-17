import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import { Routes, Route } from "react-router-dom";
import "./style.css";
declare global {
  interface Window {
    SessionReplay: { create: (options: any) => any };
    demoRecorder: any;
  }
}
const recorder = window.SessionReplay.create({
  endpoint: "/api",
  checkpointMs: 30000,
});
window.demoRecorder = recorder;
const categories = [
  { name: "Энергия", key: "energy", symbol: "ϟ", percent: 67 },
  { name: "Комьюнити", key: "community", symbol: "◕", percent: 60 },
  { name: "Команда", key: "team", symbol: "♟", percent: 100 },
];
const initialTasks = [
  {
    id: "thank-you",
    category: 1,
    icon: "👩🏻‍💼",
    tag: "ОБЩЕНИЕ",
    points: 10,
    title: "Алина Соколова отправила вам открытку. Отправьте Спасибо в ответ",
    modal: "Поблагодарите коллегу за открытку",
    description:
      "Алина Соколова прислала вам открытку. Отправьте коллеге спасибку в ответ — так вы сможете поблагодарить за внимание и тёплые слова ❤️",
    action: "Сказать спасибо",
  },
  {
    id: "support-blogs",
    category: 1,
    icon: "🤝",
    tag: "ОБЩЕНИЕ",
    points: 30,
    title: "Поддержите блоги коллег",
    modal: "Поддержите блоги коллег",
    description:
      "Откройте для себя новые идеи. Прочитайте публикации коллег и отметьте те, которые вам понравились.",
    action: "Поддержать коллег",
  },
  {
    id: "change-scene",
    category: 0,
    icon: "🌸",
    tag: "ЗАБОТА О СЕБЕ",
    points: 33,
    title: "Смените обстановку",
    modal: "Найдите время для себя",
    description:
      "Небольшая прогулка помогает перезагрузиться. Сделайте перерыв, выйдите на свежий воздух и посмотрите на привычный день по-новому.",
    action: "Я сделал перерыв",
  },
];
function Icon({ name }: { name: string }) {
  const paths: Record<string, React.ReactNode> = {
    home: (
      <>
        <path d="m3 10 9-7 9 7" />
        <path d="M5 9v12h5v-7h4v7h5V9" />
      </>
    ),
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="7" />
        <path d="m16 16 5 5" />
      </>
    ),
    bell: (
      <>
        <path d="M5 17h14l-2-4V8a5 5 0 0 0-10 0v5z" />
        <path d="M10 21h4" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="6" height="18" />
        <rect x="13" y="3" width="8" height="7" />
        <rect x="13" y="14" width="8" height="7" />
      </>
    ),
    arrow: <path d="m14 5-7 7 7 7M7 12h14" />,
  };
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name] ?? paths.grid}
    </svg>
  );
}
function Header() {
  const location = useLocation();
  const home = location.pathname === "/demo/";
  const [panel, setPanel] = useState("");
  return (
    <>
      <header className="header">
        <Link className="brand" to="/demo/">
          <span className="brand-mark" />
          Alfa People
        </Link>
        <nav className="main-nav" aria-label="Главная навигация">
          <Link
            className={home ? "active icon-nav" : "icon-nav"}
            to="/demo/"
            aria-label="Главная"
          >
            <Icon name="home" />
          </Link>
          <Link to="/demo/product" className="icon-nav" aria-label="Кольца">
            ϟ
          </Link>
          <Link className={!home ? "active" : ""} to="/demo/product">
            Личное
          </Link>
          {["Управление", "Alfa AI", "Рабочее", "Жизнь"].map((n) => (
            <button key={n} onClick={() => setPanel(n)}>
              {n}
            </button>
          ))}
        </nav>
        {!home && (
          <button
            className="square search-icon"
            aria-label="Поиск"
            onClick={() => setPanel("Поиск")}
          >
            <Icon name="search" />
          </button>
        )}
        <div className="profile-actions">
          <button
            className="square"
            aria-label="Уведомления"
            onClick={() => setPanel("Уведомления")}
          >
            <Icon name="bell" />
          </button>
          <button
            className="avatar"
            aria-label="Профиль"
            onClick={() => setPanel("Профиль")}
          >
            Д
          </button>
        </div>
      </header>
      {panel && (
        <div className="header-panel">
          <button
            className="close"
            onClick={() => setPanel("")}
            aria-label="Закрыть"
          >
            ×
          </button>
          <h3>{panel}</h3>
          {panel === "Профиль" ? (
            <>
              <p>Даниил Волков · продуктовая команда</p>
              <label className="private">
                Приватная заметка
                <input
                  data-testid="private-input"
                  type="text"
                  placeholder="Не попадёт в запись"
                />
              </label>
            </>
          ) : panel === "Поиск" ? (
            <input placeholder="Что хотите найти?" />
          ) : (
            <p>Всё самое важное — под рукой. Это демонстрационный раздел.</p>
          )}
        </div>
      )}
    </>
  );
}
function RecorderBar() {
  const [state, setState] = useState(recorder.getState());
  useEffect(() => {
    const listener = (e: any) => setState(e.detail);
    window.addEventListener("session-replay-state", listener);
    void recorder.start().catch(() => {});
    const resume = () => {const s=recorder.getState();if(!s.active&&!s.stopping&&!s.error)void recorder.start().catch(()=>{});};
    window.addEventListener("pointerdown",resume);window.addEventListener("online",resume);
    return () => {window.removeEventListener("session-replay-state", listener);window.removeEventListener("pointerdown",resume);window.removeEventListener("online",resume);};
  }, []);
  return (
    <aside className="recorder-bar">
      <span className={"status-dot " + (state.active ? "recording" : "")} />
      <span>
        {state.error
          ? "Ошибка записи"
          : state.active
            ? "Идёт запись сессии"
            : state.stopping
              ? "Отправляем события…"
              : "Демо · Session Replay"}
      </span>
      <a href="/admin/" target="_blank" rel="noreferrer">
        Админка ↗
      </a>
      {state.id && <small title={state.id}>{state.id.slice(0, 8)}</small>}
      {state.error && <strong>{state.error}</strong>}
      {state.lostTail && (
        <strong>После перезагрузки неподтверждённый хвост потерян</strong>
      )}
    </aside>
  );
}
function Art({ icon, tone = "purple" }: { icon: string; tone?: string }) {
  return <span className={"art " + tone}>{icon}</span>;
}
function Home() {
  const [tab, setTab] = useState("Виджеты"),
    [query, setQuery] = useState(""),
    [notice, setNotice] = useState("");
  return (
    <div className="home-page">
      <section className="greeting">
        <p>Добрый вечер, Даниил</p>
        <h1>
          Пусть месяц будет щедрым на хорошие новости <span>✨</span>
        </h1>
        <div className="global-search">
          <Icon name="search" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Найти сотрудника, сервис или ответ на вопрос"
          />
        </div>
        {query && (
          <div className="search-results">
            <Link to="/demo/product">Кольца · персональные рекомендации →</Link>
            <p>Результаты по запросу «{query}»</p>
          </div>
        )}
      </section>
      <section className="widgets-wrap">
        <div className="widget-tabs">
          {["Виджеты", "Соцсеть", "AI-ассистенты"].map((t) => (
            <button
              onClick={() => setTab(t)}
              className={tab === t ? "selected" : ""}
              key={t}
            >
              {t}
            </button>
          ))}
          <button
            className="settings"
            onClick={() => setNotice("Настройки виджетов сохранены")}
          >
            ⚙
          </button>
        </div>
        {tab === "Виджеты" ? (
          <div className="widget-grid">
            <section className="widget news">
              <div className="widget-eyebrow">НОВОСТИ БАНКА</div>
              {[
                "Альфа-Банк получил международную премию за розничные инновации 🏆",
                "Российские технологии — на страницах мировой прессы",
                "Новый год будет ярким. Готовимся к празднику вместе",
              ].map((n, i) => (
                <button
                  className="news-item"
                  key={n}
                  onClick={() => setNotice(n)}
                >
                  <div>
                    <h3>{n}</h3>
                    <small>15 декабря</small>
                  </div>
                  <Art
                    icon={["🏆", "🚀", "🎄"][i]}
                    tone={["peach", "red", "green"][i]}
                  />
                </button>
              ))}
              <button
                className="wide"
                onClick={() => setNotice("Вы прочитали все новости")}
              >
                Все новости
              </button>
            </section>
            <Link className="widget rings-widget" to="/demo/product">
              <div>
                <div className="widget-eyebrow">ВАШ БАЛАНС</div>
                <h2>Кольца</h2>
                <p>
                  Маленькие шаги.
                  <br />
                  Большие изменения.
                </p>
                <span className="text-link">Мои рекомендации ↗</span>
              </div>
              <Rings miniature />
            </Link>
            <button
              className="widget small-widget"
              onClick={() => setNotice("У вас пока нет заявок")}
            >
              <h3>Мои заявки</h3>
              <strong>
                Нет
                <br />
                заявок
              </strong>
              <p>На согласовании</p>
            </button>
            <button
              className="widget small-widget"
              onClick={() => setNotice("Новая ИТ-заявка создана")}
            >
              <h3>ИТ-заявки</h3>
              <p>Создайте заявку</p>
              <Art icon="💻" tone="red" />
            </button>
            <button
              className="widget medium-widget"
              onClick={() => setNotice("Подбор: новая заявка")}
            >
              <h3>Подбор</h3>
              <p>
                Вы можете начать подбор
                <br />и посмотреть историю
              </p>
              <Art icon="🧩" />
            </button>
            <section className="widget learning">
              <h3>Каталог обучения</h3>
              {[
                "ИИ-грамотность: новое в банке",
                "Тренинг по основам искусственного интеллекта",
                "ИИ-тренажёр по промптингу",
                "ИИ-агенты: автоматизация рутины",
              ].map((x, i) => (
                <button
                  className="learning-item"
                  key={x}
                  onClick={() => setNotice(x)}
                >
                  <Art icon={["🪐", "💡", "🎯", "🤖"][i]} />
                  <div>
                    {x}
                    <small>{i === 1 ? "Вебинар" : "Дистанционный курс"}</small>
                  </div>
                </button>
              ))}
            </section>
            <section className="widget help-widget">
              <h3>Помощь</h3>
              {[
                "Бланки и шаблоны документов",
                "Настройка Indeed для iOS",
                "Настройка Indeed для Android",
              ].map((x, i) => (
                <button
                  className="learning-item"
                  key={x}
                  onClick={() => setNotice(x)}
                >
                  <Art icon={i ? "🔑" : "📄"} tone={i ? "purple" : "red"} />
                  <div>
                    {x}
                    <small>{i ? "INDEED код" : "Фирменный стиль"}</small>
                  </div>
                </button>
              ))}
            </section>
            <button
              className="widget medium-widget"
              onClick={() => setNotice("Ваша траектория развития открыта")}
            >
              <h3>Моё обучение</h3>
              <p>Траектория развития</p>
              <Art icon="📚" tone="blue" />
            </button>
            <section className="widget postcards">
              <h3>Открытки</h3>
              <p>
                Отправляйте по поводу
                <br />
                или просто так
              </p>
              <div>
                {["🍀", "🎁", "⛸️"].map((i) => (
                  <button
                    key={i}
                    onClick={() =>
                      setNotice(
                        "Открытка выбрана. Хороший повод сказать спасибо!",
                      )
                    }
                  >
                    <Art icon={i} tone="peach" />
                  </button>
                ))}
              </div>
            </section>
            <button
              className="widget medium-widget"
              onClick={() => setNotice("Коллега добавлен в подписки")}
            >
              <h3>Подписки</h3>
              <p>
                Добавляйте коллег, чтобы быстро
                <br />с ними связаться
              </p>
              <Art icon="❤️" tone="peach" />
            </button>
          </div>
        ) : (
          <div className="tab-placeholder">
            <Art icon={tab === "Соцсеть" ? "💬" : "✦"} />
            <h2>{tab}</h2>
            <p>Здесь начинаются новые идеи и знакомства</p>
            <Link className="primary" to="/demo/product">
              Перейти к рекомендациям
            </Link>
          </div>
        )}
      </section>
      {notice && (
        <div role="status" className="toast" onClick={() => setNotice("")}>
          {notice}
          <span>×</span>
        </div>
      )}
    </div>
  );
}
function Rings({
  miniature = false,
  values = [67, 60, 100],
}: {
  miniature?: boolean;
  values?: number[];
}) {
  return (
    <svg
      className={"rings " + (miniature ? "miniature" : "")}
      viewBox="0 0 300 300"
      role="img"
      aria-label={`Кольца: энергия ${values[0]}%, комьюнити ${values[1]}%, команда ${values[2]}%`}
    >
      <defs>
        {["#8470ff", "#3389ff", "#ed4bb8"].map((c, i) => (
          <linearGradient id={"ring" + i + (miniature ? "mini" : "")} key={c}>
            <stop stopColor={c} stopOpacity=".45" />
            <stop offset="1" stopColor={c} />
          </linearGradient>
        ))}
      </defs>
      {[120, 91, 62].map((r, i) => (
        <g key={r} transform="rotate(-90 150 150)">
          <circle
            cx="150"
            cy="150"
            r={r}
            fill="none"
            stroke="#f1f3f4"
            strokeWidth="23"
          />
          <circle
            cx="150"
            cy="150"
            r={r}
            fill="none"
            stroke={`url(#ring${i}${miniature ? "mini" : ""})`}
            strokeWidth="23"
            strokeLinecap="round"
            strokeDasharray={`${(2 * Math.PI * r * values[i]) / 100} ${2 * Math.PI * r}`}
          />
        </g>
      ))}
      <text x="150" y="35" textAnchor="middle" fill="white" fontSize="17">
        ϟ
      </text>
      <text x="150" y="64" textAnchor="middle" fill="white" fontSize="14">
        ◕
      </text>
      <text x="150" y="94" textAnchor="middle" fill="white" fontSize="13">
        ♟
      </text>
    </svg>
  );
}
type HistoryRow = {
  date: string;
  category: number;
  points: number;
  title: string;
  game?: boolean;
};
const baseHistory: HistoryRow[] = [
  {
    date: "15 декабря 2026",
    category: 2,
    points: 50,
    title: "Обсудите нагрузку сотрудника",
  },
  {
    date: "15 декабря 2026",
    category: 0,
    points: 5,
    title: "Мини-игры",
    game: true,
  },
  {
    date: "14 декабря 2026",
    category: 1,
    points: 30,
    title: "Запланируйте совместный досуг с коллегами",
  },
  {
    date: "14 декабря 2026",
    category: 0,
    points: 33,
    title: "Запланируйте досуг",
  },
  ...[11, 10, 10].map((day) => ({
    date: day + " декабря 2026",
    category: 0,
    points: 5,
    title: "Мини-игры",
    game: true,
  })),
  {
    date: "9 декабря 2026",
    category: 1,
    points: 33,
    title: "Мария Лебедева получила ачивку — поздравьте коллегу",
  },
  ...[
    "Поддержите коллегу в ответ — отправьте спасибку",
    "Запланируйте совместный досуг с коллегами",
    "Поздравьте кого-нибудь из коллег открыткой",
    "Обсудите нагрузку сотрудника",
  ].map((title, i) => ({
    date: "8 декабря 2026",
    category: i === 3 ? 2 : 1,
    points: i === 3 ? 50 : 33,
    title,
  })),
];
function Product({ history = false }: { history?: boolean }) {
  const navigate = useNavigate(),
    location = useLocation(),
    params = useParams();
  const [filter, setFilter] = useState(-1),
    [done, setDone] = useState<string[]>(() =>
      JSON.parse(sessionStorage.getItem("alfa.demo.done") || "[]"),
    ),
    [dismissed, setDismissed] = useState<string[]>([]),
    [info, setInfo] = useState(false),
    [network, setNetwork] = useState(""),
    [failNetwork, setFailNetwork] = useState(true),
    [expanded, setExpanded] = useState(false),
    [ringsState,setRingsState]=useState<"ready"|"loading"|"error">("ready");
  const selected = initialTasks.find((t) => t.id === params.id);
  const modal = selected || info;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (modal) {
      closeRef.current?.focus();
      const fn = (e: KeyboardEvent) => {
        if (e.key === "Escape") close();
      };
      document.addEventListener("keydown", fn);
      return () => document.removeEventListener("keydown", fn);
    }
  }, [!!modal]);
  const close = () => {
    setInfo(false);
    if (selected) navigate("/demo/product");
  };
  function finish(id: string) {
    const next = [...new Set([...done, id])];
    setDone(next);
    sessionStorage.setItem("alfa.demo.done", JSON.stringify(next));
    navigate("/demo/product");
  }
  async function action() {
    setNetwork("loading");
    try {
      const res = await fetch("/api/demo/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fail: failNetwork, delay: 700 }),
      });
      setNetwork(res.ok ? "success" : "error");
    } catch {
      setNetwork("error");
    }
  }
  async function loadRings(simulateFailure:boolean){
    setRingsState('loading');
    try{const response=await fetch('/api/demo/rings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fail:simulateFailure})});
      if(!response.ok){setRingsState('error');return;}setRingsState('ready');
    }catch{setRingsState('error');}
  }
  const values = categories.map((c, i) =>
    Math.min(
      100,
      c.percent +
        initialTasks
          .filter((t) => done.includes(t.id) && t.category === i)
          .reduce((n, t) => n + t.points, 0),
    ),
  );
  const historyRows: HistoryRow[] = [
    ...done.map((id) => {
      const task = initialTasks.find((t) => t.id === id)!;
      return {
        date: "16 декабря 2026",
        category: task.category,
        points: task.points,
        title: task.modal,
      };
    }),
    ...baseHistory,
  ];
  if(ringsState!=='ready')return <main className="rings-service-screen" aria-busy={ringsState==='loading'}>{ringsState==='loading'?<><div className="rings-loading-orbit"/><h1>Загружаем сервис «Кольца»…</h1><p>Подождите немного</p></>:<section role="alert"><span className="rings-service-icon">ϟ</span><p className="eyebrow">СЕРВИС «КОЛЬЦА»</p><h1>Не удалось загрузить</h1><p>Попробуйте ещё раз.</p><button className="primary" onClick={()=>void loadRings(false)}>Попробовать ещё раз</button><button className="secondary" onClick={()=>setRingsState('ready')}>Вернуться к Кольцам</button></section>}</main>;
  return (
    <main className={"product-page " + (history ? "history-page" : "")}>
      <div className="page-heading">
        <button
          className="square"
          aria-label="Назад"
          onClick={() => navigate(history ? "/demo/product" : "/demo/")}
        >
          <Icon name="arrow" />
        </button>
        <Link className="square" to="/demo/" aria-label="Все виджеты">
          <Icon name="grid" />
        </Link>
        <h1>Кольца</h1>
        <span className="page-kicker">ВАШ ЕЖЕДНЕВНЫЙ БАЛАНС</span>
      </div>
      {history ? (
        <section className="history">
          <h2>История баллов</h2>
          {historyRows.map((row, i) => (
            <React.Fragment key={i}>
              {(i === 0 || historyRows[i - 1].date !== row.date) && (
                <h3 className="history-date">{row.date}</h3>
              )}
              <div className="history-row">
                <Art icon={row.game ? "🎲" : "✓"} />
                <div>
                  <h3>{categories[row.category].name}</h3>
                  <p>{row.title}</p>
                </div>
                <strong className={categories[row.category].key}>
                  +{row.points} <span>{categories[row.category].symbol}</span>
                </strong>
              </div>
            </React.Fragment>
          ))}
        </section>
      ) : (
        <div className="product-grid">
          <section className="balance">
            <div className="balance-tabs">
              {["Все", "Энергия", "Комьюнити", "Команда"].map((n, i) => (
                <button
                  key={n}
                  className={filter === i - 1 ? "current" : ""}
                  onClick={() => setFilter(i - 1)}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="ring-stage">
              <button
                className="ring-arrow"
                aria-label="Предыдущее кольцо"
                onClick={() => setFilter((f) => (f <= -1 ? 2 : f - 1))}
              >
                ←
              </button>
              <Rings values={values} />
              <button
                className="ring-arrow"
                aria-label="Следующее кольцо"
                onClick={() => setFilter((f) => (f >= 2 ? -1 : f + 1))}
              >
                →
              </button>
            </div>
            <div className="metrics">
              {categories.map((c, i) => (
                <button
                  key={c.key}
                  onClick={() => setFilter(i)}
                  className={c.key}
                >
                  <strong>
                    {c.symbol} {values[i]}%
                  </strong>
                  <span>{c.name.toLowerCase()} ›</span>
                </button>
              ))}
            </div>
            <div className="observation">
              <div className="widget-eyebrow">МАЛЕНЬКИЕ ШАГИ К ЛУЧШЕМУ</div>
              <h2>Наблюдение</h2>
              <p>
                Здорово, что вы находите время для приятных слов! Даже небольшая
                открытка может поднять настроение и сделать чей-то день немного
                лучше <span>❤️</span>
              </p>
              <span className="happy-heart">
                ♥<i>⌣</i>
              </span>
            </div>
            <div className="product-links">
              <Link to="/demo/product/history">
                <span>🎟️</span>История баллов<b>›</b>
              </Link>
              <button onClick={() => setInfo(true)}>
                <span>💡</span>Как это работает?<b>›</b>
              </button>
            </div>
          </section>
          <section className="tasks">
            <div className="tasks-heading">
              <h2>Задания на сегодня</h2>
              <small>ВЫПОЛНЕНО {1 + done.length}/4</small>
            </div>
            <div className="task-list">
              {initialTasks
                .filter(
                  (t) =>
                    !done.includes(t.id) &&
                    !dismissed.includes(t.id) &&
                    (filter === -1 || filter === t.category),
                )
                .map((t) => (
                  <article className="task-card" key={t.id}>
                    <span className="task-icon">{t.icon}</span>
                    <div className="task-content">
                      <div className="task-meta">
                        <span>{t.tag}</span>
                        <span className={"badge " + categories[t.category].key}>
                          +{t.points} {categories[t.category].symbol}
                        </span>
                      </div>
                      <h3>{t.title}</h3>
                      <Link
                        className="primary"
                        to={"/demo/product/recommendations/" + t.id}
                      >
                        Посмотреть
                      </Link>
                    </div>
                    <button
                      className="dismiss"
                      aria-label={"Скрыть: " + t.title}
                      onClick={() => setDismissed((d) => [...d, t.id])}
                    >
                      ×
                    </button>
                  </article>
                ))}
              {initialTasks.filter(
                (t) =>
                  !done.includes(t.id) &&
                  !dismissed.includes(t.id) &&
                  (filter === -1 || filter === t.category),
              ).length === 0 && (
                <div className="empty-tasks">
                  <Art icon="✨" />
                  <h3>
                    {done.length === 3
                      ? "Все задания выполнены!"
                      : "На сегодня всё"}
                  </h3>
                  <p>Выделите немного времени для себя</p>
                  <button
                    onClick={() => {
                      setFilter(-1);
                      setDismissed([]);
                    }}
                  >
                    Показать все рекомендации
                  </button>
                </div>
              )}
            </div>
          </section>
          <section
            className={"demo-interactions " + (expanded ? "expanded" : "")}
          >
            <button
              className="disclosure"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              Лаборатория демо <span>{expanded ? "−" : "+"}</span>
            </button>
            {expanded && (
              <div>
                <p>Проверьте, как действия и запросы появляются в записи.</p>
                <button className="primary simulate-rings" onClick={()=>void loadRings(true)}>Симулировать ошибку загрузки «Колец»</button>
                <label className="private">
                  Приватная заметка
                  <input
                    data-testid="private-input"
                    placeholder="Значение скрыто от рекордера"
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={failNetwork}
                    onChange={(e) => setFailNetwork(e.target.checked)}
                  />{" "}
                  Вернуть ошибку 500
                </label>
                <button
                  className="primary"
                  onClick={action}
                  disabled={network === "loading"}
                >
                  {network === "loading"
                    ? "Загрузка…"
                    : network === "error"
                      ? "Повторить запрос"
                      : "Выполнить действие"}
                </button>
                {network === "error" && (
                  <p role="alert">
                    Не удалось выполнить действие. Попробуйте ещё раз.
                  </p>
                )}
                {network === "success" && (
                  <p role="status">Действие успешно выполнено ✓</p>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {params.id && !selected && (
        <div className="not-found">
          Рекомендация не найдена. <Link to="/demo/product">К списку</Link>
        </div>
      )}
      {modal && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close();
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
            onKeyDown={(e) => {
              if (e.key === "Tab") {
                const items =
                  e.currentTarget.querySelectorAll<HTMLElement>(
                    "button,a,input",
                  );
                const first = items[0],
                  last = items[items.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                  e.preventDefault();
                  last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
          >
            <div className="modal-heading">
              <span className="task-icon">{selected?.icon ?? "💡"}</span>
              <h2 id="modal-title">
                {selected?.modal ?? "Маленькие действия — большой эффект"}
              </h2>
              <button
                ref={closeRef}
                className="close"
                onClick={close}
                aria-label="Закрыть рекомендацию"
              >
                ×
              </button>
            </div>
            <div className="modal-description">
              {selected?.description ??
                "Кольца помогают поддерживать баланс: заботиться о себе, общаться с коллегами и быть частью команды. Выполняйте рекомендации, получайте баллы и наблюдайте за своим прогрессом."}
            </div>
            <div className="modal-actions">
              {selected ? (
                <>
                  <button
                    className="primary"
                    disabled={done.includes(selected.id)}
                    onClick={() => finish(selected.id)}
                  >
                    {done.includes(selected.id)
                      ? "Уже выполнено"
                      : selected.action}{" "}
                    <span className={categories[selected.category].key}>
                      +{selected.points} {categories[selected.category].symbol}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setDismissed((d) => [...d, selected.id]);
                      close();
                    }}
                  >
                    Отказаться
                  </button>
                </>
              ) : (
                <button className="primary" onClick={close}>
                  Всё понятно
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
function App() {
  const location = useLocation();
  return (
    <div
      className={location.pathname === "/demo/" ? "app home" : "app"}
      data-synthetic
    >
      <Header />
      <Routes>
        <Route path="/demo/" element={<Home />} />
        <Route path="/demo/product" element={<Product />} />
        <Route path="/demo/product/history" element={<Product history />} />
        <Route path="/demo/product/recommendations/:id" element={<Product />} />
        <Route
          path="*"
          element={
            <div className="not-found">
              <h1>Страница не найдена</h1>
              <Link to="/demo/">На главную</Link>
            </div>
          }
        />
      </Routes>
      <footer>
        <div>
          011-1111 — Help Desk | IT-поддержка
          <br />
          013-3777 — Human Help | HR-поддержка
        </div>
        <a href="/admin/" target="_blank" rel="noreferrer">
          Session Replay ↗
        </a>
        <button onClick={() => alert("Это синтетическое демо Alfa People")}>
          Помощь
        </button>
      </footer>
      <RecorderBar />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
