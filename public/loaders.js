// Playful loading animations for the "记录" buttons (white line art; styles in
// styles.css under "record loaders"). Each one replaces the button text while a
// card is being saved:
//   food      – steam rises from a bowl of rice, chopsticks lift a grain
//   treadmill – a little runner on a moving treadmill belt
//   curl      – a figure curling a dumbbell, "+1" on every rep

const ART = {
  food: `
    <svg class="loader loader--food" viewBox="0 0 64 40" aria-hidden="true">
      <path class="loader__steam" d="M22 13c-2.5-2.5 2.5-4.5 0-7" />
      <path class="loader__steam" d="M29 12c-2.5-2.5 2.5-4.5 0-7" />
      <path class="loader__steam" d="M36 13c-2.5-2.5 2.5-4.5 0-7" />
      <path class="loader__rice" d="M15 22.5c1.6-5 6.4-8 14-8s12.4 3 14 8z" />
      <path class="loader__solid" d="M11 23.5h36c0 7.5-6.5 12.5-14 12.5h-8c-7.5 0-14-5-14-12.5z" />
      <rect class="loader__solid" x="22" y="36.5" width="14" height="2.6" rx="1.3" />
      <g class="loader__chopsticks">
        <path class="loader__line" d="M58 3 37 17" />
        <path class="loader__line" d="M61 6 39 19" />
        <ellipse class="loader__solid" cx="38" cy="18.6" rx="1.8" ry="1.15" />
      </g>
    </svg>`,
  // incline run: the belt rises to the right, the runner leans into the hill
  treadmill: `
    <svg class="loader loader--run" viewBox="0 0 64 40" aria-hidden="true">
      <path class="loader__line" d="M50.5 28.6 56 9" />
      <path class="loader__line" d="M55 12.5 44 15" />
      <rect class="loader__solid" x="51.5" y="4.5" width="10" height="5.5" rx="1.6" transform="rotate(-14 56.5 7)" />
      <path class="loader__belt" d="M5 37.6 53 27.6" />
      <path class="loader__line loader__line--thin" d="M4.6 40.6 54.6 30.2" />
      <path class="loader__line loader__line--thin" d="M52.5 30.6 54 39.6" />
      <g class="loader__runner">
        <circle class="loader__solid" cx="31.6" cy="5" r="3.2" />
        <path class="loader__line" d="M30.8 8.8 27.4 18.4" />
        <path class="loader__line loader__limb loader__arm-a" d="M30 10.8 28.8 16.2 32.8 19" />
        <path class="loader__line loader__limb loader__arm-b" d="M30 10.8 28.8 16.2 32.8 19" />
        <path class="loader__line loader__limb loader__leg-a" d="M27.4 18.4 30.2 25.2 28.6 31.6" />
        <path class="loader__line loader__limb loader__leg-b" d="M27.4 18.4 30.2 25.2 28.6 31.6" />
      </g>
    </svg>`,
  // a strong arm: the bicep swells at the top of each rep
  curl: `
    <svg class="loader loader--curl" viewBox="0 0 64 40" aria-hidden="true">
      <circle class="loader__solid" cx="15" cy="6.5" r="3.4" />
      <path class="loader__solid" d="M11.6 11.2h7l-1.2 11.6-1.2 11.4h-2.4l-1.2-11.4z" />
      <path class="loader__line loader__line--thick" d="M17.2 12.4 22.6 24" />
      <ellipse class="loader__solid loader__bicep" cx="21.6" cy="17" rx="2.9" ry="5.4" />
      <g class="loader__forearm">
        <path class="loader__line loader__line--thick" d="M22.6 24h11" />
        <path class="loader__line loader__line--thin" d="M34.6 18v12" />
        <rect class="loader__solid" x="31.9" y="14.8" width="5.4" height="4.8" rx="1.3" />
        <rect class="loader__solid" x="31.9" y="28.4" width="5.4" height="4.8" rx="1.3" />
        <circle class="loader__solid" cx="34.6" cy="24" r="2.5" />
      </g>
      <text class="loader__plus" x="40" y="12">+1</text>
    </svg>`,
};

export function createLoader(kind) {
  const wrap = document.createElement('span');
  wrap.className = 'record-loader';
  wrap.innerHTML = `${ART[kind] ?? ART.food}<span class="record-loader__text">记录中…</span>`;
  return wrap;
}
