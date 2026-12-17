// Short, spatialized transients. Build the audio graph only on the first user gesture.
(() => {
  const button = document.getElementById('rally-sound');
  const stage = document.getElementById('court-stage');
  let context;
  let noise;
  let enabled = false;

  button.addEventListener('click', () => {
    if (!context) {
      context = new AudioContext();
      noise = context.createBuffer(1, Math.ceil(context.sampleRate * .12), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    }
    enabled = !enabled;
    if (enabled) context.resume();
    else context.suspend();
    button.classList.toggle('is-active', enabled);
    button.title = enabled ? 'Ton ausschalten' : 'Ton einschalten';
    button.setAttribute('aria-label', button.title);
  });

  stage.addEventListener('osk-hit', ({ detail: { courtId, kind } }) => {
    if (!enabled || document.hidden || context.state !== 'running') return;
    const bounce = kind === 'bounce';
    const power = { bounce: .32, stroke: .72, serve: .9, launch: 1.25 }[kind];
    const pan = context.createStereoPanner();
    pan.pan.value = courtId === 1 ? -.45 : .45;
    pan.connect(context.destination);

    const now = context.currentTime;
    function transient(source, output, level, duration) {
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(level * power, now + .002);
      gain.gain.exponentialRampToValueAtTime(.0001, now + duration);
      output.connect(gain).connect(pan);
      source.start(now);
      source.stop(now + duration);
    }

    // Low hollow thump and the much shorter snap of string or clay.
    const ball = context.createOscillator();
    const pitch = (bounce ? 165 : 305) * (.93 + Math.random() * .14);
    ball.frequency.setValueAtTime(pitch, now);
    ball.frequency.exponentialRampToValueAtTime(pitch * .55, now + .05);
    transient(ball, ball, .16, .115);

    const snap = context.createBufferSource();
    snap.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = bounce ? 720 : 1750;
    snap.connect(filter);
    transient(snap, filter, .55, bounce ? .085 : .052);
  });
})();
