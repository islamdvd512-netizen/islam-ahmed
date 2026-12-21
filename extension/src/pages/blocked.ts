import { currentLanguage, localize, send } from './common.js';

const params = new URLSearchParams(location.search);
const reason = params.get('reason') ?? 'site';

void (async () => {
  const t = localize(await currentLanguage());
  const reasonEl = document.getElementById('reason')!;
  reasonEl.textContent = t(reason === 'search' ? 'blocked.search' : reason === 'custom' ? 'blocked.custom' : 'blocked.site');
  void send({ type: 'blocked-page', reason }).catch(() => undefined);

  document.getElementById('back')!.addEventListener('click', () => {
    if (history.length > 1) history.back();
    // Nothing to go back to (opened in a new tab): leave for a blank page.
    setTimeout(() => location.replace('about:blank'), 600);
  });

  const circle = document.getElementById('circle')!;
  const label = document.getElementById('breath')!;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const steps: Array<[string, 'breathe.in' | 'breathe.hold' | 'breathe.out', number]> = [
    ['in', 'breathe.in', 4000],
    ['hold', 'breathe.hold', 4000],
    ['out', 'breathe.out', 6000],
  ];
  const run = (i: number, rounds: number) => {
    if (rounds <= 0) {
      circle.className = 'circle';
      label.textContent = '';
      timer = null;
      return;
    }
    const [cls, key, ms] = steps[i]!;
    circle.className = `circle ${cls}`;
    label.textContent = t(key);
    timer = setTimeout(() => run((i + 1) % steps.length, i === steps.length - 1 ? rounds - 1 : rounds), ms);
  };
  document.getElementById('breathe')!.addEventListener('click', () => {
    if (timer) clearTimeout(timer);
    run(0, 4);
  });
})();
