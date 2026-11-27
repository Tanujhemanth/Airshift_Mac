import { GEN_AI_INSTRUCTION } from './logic.mjs';
import { evidenceFor } from './plan-answer.mjs';

const aiOptions = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
export function createAssistant({ question, button, cancelButton, form, showStatus, showAnswer, context }) {
  let nano = 'checking';
  let active = null;
  let worker = null;
  let localReady = false;
  let mode = 'guide';
  function sync() {
    if (active) return;
    mode = ['available', 'downloadable', 'downloading'].includes(nano) ? 'nano' : 'small';
    const supported = mode === 'nano' || (typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined');
    button.disabled = !supported || !context() || nano === 'checking';
    button.textContent = mode === 'nano' ? 'Ask Gemini Nano' : localReady ? 'Ask FLAN-T5' : 'Load AI and ask';
    cancelButton.hidden = true;
    if (!supported) return showStatus('The language models need desktop Chrome with Gemini Nano or a browser with WebAssembly and workers.');
    if (nano === 'checking') return showStatus('Checking on-device models…');
    if (mode === 'nano') return showStatus(nano === 'available' ? 'Gemini Nano is available on this device.' : 'Chrome will download Gemini Nano on first use.');
    showStatus(localReady ? 'FLAN-T5 is ready on this device.' :
      'Google FLAN-T5 runs here after an optional first download of about 95 MB of model weights plus the runtime. Your question stays on this device.');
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
  function reset() {
    if (active) {
      const pending = active;
      active = null;
      pending.abort();
      if (mode === 'small') releaseWorker();
    }
    showAnswer('');
    sync();
  }
  cancelButton.addEventListener('click', reset);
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
    const run = new AbortController();
    active = run;
    button.disabled = true;
    cancelButton.hidden = false;
    showAnswer('');
    let session;
    try {
      let answer;
      let label;
      const facts = evidenceFor(selected);
      if (mode === 'nano') {
        label = 'Gemini Nano';
        showStatus('Preparing Gemini Nano…');
        session = await LanguageModel.create({
          ...aiOptions, signal: run.signal, initialPrompts: [{ role: 'system', content: GEN_AI_INSTRUCTION }],
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', evt => {
              if (!run.signal.aborted) showStatus('Downloading Gemini Nano · ' + Math.round(evt.loaded * 100) + '%');
            });
          }
        });
        showStatus('Gemini Nano is reading your plan…');
        answer = await session.prompt(JSON.stringify({ question: questionText, ...selected }), { signal: run.signal });
      } else {
        label = 'FLAN-T5 · grounded in your plan';
        showStatus(localReady ? 'Reading your plan…' : 'Loading the on-device model…');
        answer = await smallAnswer(questionText, facts, run.signal);
      }
      if (!run.signal.aborted) showAnswer(label + '\n' + answer.trim());
    } catch (error) {
      if (!run.signal.aborted) {
        if (mode === 'small') { releaseWorker(); showAnswer(error.message); }
        else { nano = 'unavailable'; showAnswer('Gemini Nano could not run. The FLAN-T5 option below can answer on this device.'); }
      }
    } finally {
      session?.destroy();
      if (active === run) { active = null; sync(); }
    }
  }
  form.addEventListener('submit', ask);
  return { reset, sync, check };
}
