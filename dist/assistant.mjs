import { GEN_AI_INSTRUCTION } from './logic.mjs';
import { evidenceFor, instantAnswer, focusPassages, supportedPassage } from './plan-answer.mjs';

const aiOptions = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
export function createAssistant({ question, button, cancelButton, form, showStatus, showAnswer, context }) {
  const aiButton = form.querySelector('#askGenAi');
  let nano = 'checking';
  let active = null;
  let worker = null;
  let localReady = false;
  let mode = 'guide';
  function sync() {
    if (active) return;

    mode = ['available', 'downloadable', 'downloading']
      .includes(nano) ? 'nano' : 'small';

    const supported = mode === 'nano' ||
      (typeof Worker !== 'undefined' &&
       typeof WebAssembly !== 'undefined');

    const ready = Boolean(context());

    button.disabled = !ready;
    button.textContent = 'Ask instantly';

    aiButton.disabled =
      !ready || !supported || nano === 'checking';

    aiButton.textContent = 'Ask with GenAI';
    cancelButton.hidden = true;

    if (!ready)
      return showStatus('Load a valid air-quality plan first.');

    if (!supported)
      return showStatus('Instant answers ready. This browser cannot run the local AI model.');

    showStatus(localReady || nano === 'available'
      ? 'Instant answers and on-device AI are ready.'
      : 'Instant answers are ready. GenAI is optional and may require a first-time model download.');
  }
  async function check() {
    try { nano = globalThis.LanguageModel ? await LanguageModel.availability(aiOptions) : 'unavailable'; }
    catch { nano = 'unavailable'; }
    sync();
  }
  function releaseWorker() {
    worker?.terminate();
    worker = null;
    localReady = false;
  }
  function reset({ keepAnswer = false } = {}) {
    if (active) {
      const pending = active;
      active = null;
      pending.abort();
      if (mode === 'small') releaseWorker();
    }
    if (!keepAnswer) showAnswer('');
    sync();
  }
  cancelButton.addEventListener('click', () => reset({ keepAnswer: true }));
  async function smallAnswer(questionText, facts, signal) {
    if (!worker) worker = new Worker(new URL('./language-worker.mjs', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(reject, new Error('The first model download timed out. You can retry on a faster connection.')), 240000);
      const currentWorker = worker;
      const finish = (fn, value) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        currentWorker.onmessage = currentWorker.onerror = null;
        fn(value);
      };
      const abort = () => finish(reject, new DOMException('Cancelled', 'AbortError'));
      signal.addEventListener('abort', abort, { once: true });
      currentWorker.onerror = () => finish(reject, new Error('This browser could not start the local language model.'));
      currentWorker.onmessage = ({ data }) => {
        if (data.progress) return showStatus(data.progress);
        if (data.error) return finish(reject, new Error(data.error));
        if (data.answer) { localReady = true; finish(resolve, data.answer); }
      };
      currentWorker.postMessage({ question: questionText, passages: facts });
    });
  }
  async function ask(event) {
    event.preventDefault();
    const selected = context();
    const questionText = question.value.trim();
    if (!selected || !questionText || active) return;
    const facts = evidenceFor(selected);
    const quick = 'Instant plan-based answer\n' +
      instantAnswer(questionText, facts);

    showAnswer(quick);

    // Never load a language model for an instant answer.
    if (event.submitter !== aiButton) return;

    const run = new AbortController();
    active = run;
    button.disabled = true;
    aiButton.disabled = true;
    cancelButton.hidden = false;
    let session;
    try {
      let answer;
      let label;
      if (mode === 'nano') {
        label = 'Gemini Nano';
        showStatus('Preparing Gemini Nano…');
        session = await LanguageModel.create({
          ...aiOptions, signal: run.signal, initialPrompts: [{ role: 'system', content: GEN_AI_INSTRUCTION +
              ' Select one exact contiguous excerpt of at least three words from the supplied evidence, or respond unknown.' }],
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', evt => {
              if (!run.signal.aborted) showStatus('Downloading Gemini Nano · ' + Math.round(evt.loaded * 100) + '%');
            });
          }
        });
        showStatus('Gemini Nano is reading your plan…');
        const focused = focusPassages(questionText, facts);
        const generated = await session.prompt(
          JSON.stringify({ question: questionText, evidence: focused }),
          { signal: run.signal }
        );
        answer = supportedPassage(generated, focused) ??
          'No additional supported explanation was found. Use the plan-based answer above.';
      } else {
        label = 'FLAN-T5 · grounded in your plan';
        showStatus(localReady ? 'Reading your plan…' : 'Loading the on-device model…');
        answer = await smallAnswer(questionText, facts, run.signal);
      }
      if (!run.signal.aborted) showAnswer(quick + '\n\n' + label + '\n' + answer.trim());
    } catch (error) {
      if (!run.signal.aborted) {
        if (mode === 'small') { releaseWorker(); showAnswer(quick + '\n\nOptional AI unavailable: ' + error.message); }
        else { nano = 'unavailable'; showAnswer(quick + '\n\nGemini Nano unavailable. You can retry with FLAN-T5.'); }
      }
    } finally {
      session?.destroy();
      if (active === run) { active = null; sync(); }
    }
  }
  form.addEventListener('submit', ask);
  return { reset, sync, check };
}
