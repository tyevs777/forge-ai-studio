export type StarterAppFile = {
  path: string;
  content: string;
};

export const STATIC_WEB_STARTER_FILES: readonly StarterAppFile[] = [
  {
    path: "index.html",
    content: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="description" content="A small static web app starter.">
    <title>Static App Starter</title>
    <link rel="stylesheet" href="styles.css">
    <script src="app.js" defer></script>
  </head>
  <body>
    <main class="card" aria-labelledby="page-title">
      <h1 id="page-title">A place to start</h1>
      <p class="intro">Edit these files in Code Studio to make this project yours.</p>
      <button class="counter" type="button" data-count-button>
        Clicks <output data-count-output aria-live="polite">0</output>
      </button>
      <p class="notice">This starter is saved as files only. It has not been run.</p>
    </main>
  </body>
</html>
`,
  },
  {
    path: "styles.css",
    content: `:root {
  color-scheme: light;
  font-family: system-ui, sans-serif;
  color: #1d252b;
  background: #f2f5f6;
}

* {
  box-sizing: border-box;
}

body {
  min-height: 100vh;
  display: grid;
  place-items: center;
  margin: 0;
  padding: 24px;
}

.card {
  width: min(100%, 560px);
  padding: clamp(24px, 6vw, 48px);
  border: 1px solid #dbe3e6;
  border-radius: 20px;
  background: #fff;
  box-shadow: 0 18px 50px rgb(26 45 55 / 8%);
}

h1 {
  margin: 0 0 12px;
  font-size: clamp(2rem, 8vw, 3.5rem);
  letter-spacing: -0.05em;
}

.intro,
.notice {
  color: #53646d;
  line-height: 1.6;
}

.counter {
  margin-top: 18px;
  padding: 12px 18px;
  border: 0;
  border-radius: 10px;
  background: #174b63;
  color: #fff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.counter:focus-visible {
  outline: 3px solid #f2a45a;
  outline-offset: 3px;
}

.notice {
  margin: 24px 0 0;
  font-size: 0.85rem;
}
`,
  },
  {
    path: "app.js",
    content: `const button = document.querySelector("[data-count-button]");
const output = document.querySelector("[data-count-output]");

if (button instanceof HTMLButtonElement && output instanceof HTMLOutputElement) {
  let count = 0;
  button.addEventListener("click", () => {
    count += 1;
    output.value = String(count);
  });
}
`,
  },
];
