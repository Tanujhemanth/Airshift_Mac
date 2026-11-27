import { focusPassages, supportedPassage } from './plan-answer.mjs';

const MODEL = 'Xenova/flan-t5-small';
const REVISION = '311454e83bc784267fd7eef5940ee854144abbec';
let model;
async function loadModel() {
  if (model) return model;
  const { env, pipeline } =
    await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js');
  env.allowLocalModels = false;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  model = await pipeline('text2text-generation', MODEL, {
    revision: REVISION,
    dtype: 'q8',
    device: 'wasm',
    progress_callback(info) {
      if (info.status === 'progress' && info.file?.endsWith('.onnx') && Number.isFinite(info.progress)) {
        const component = info.file.includes('encoder') ? 'encoder' : 'decoder';
        self.postMessage({
          progress: 'Loading the language model ' + component + ' · ' + Math.round(info.progress) + '%',
        });
      }
    },
  });
  return model;
}
self.onmessage = async ({ data: { question, passages } }) => {
  try {
    const generate = await loadModel();
    self.postMessage({ progress: 'FLAN-T5 is reading your plan…' });
    const focused = focusPassages(question, passages);
    const options = Object.values(focused);
    const context = options.join('\n');
    const prompt = `Answer with a short phrase from the passage. If the passage cannot answer the question, say unknown.\nPassage: ${context}\nQuestion: ${question}\nAnswer:`;
    const [result] = await generate(prompt, { max_new_tokens: 44, do_sample: false });
    let answer = supportedPassage(result.generated_text, focused);
    if (!answer && options.length === 1) answer = options[0];
    if (!answer) {
      const select = `Choose the most relevant topic for this question. Return one word from: timing (air forecast or comparing exposure), home (cooking, indoor air or filters), travel (transport or emissions), routine (daily activity, school or community plans), unrelated (any other topic).\nQuestion: ${question}\nTopic:`;
      const [topic] = await generate(select, { max_new_tokens: 8, do_sample: false });
      const key = topic.generated_text
        .trim()
        .toLowerCase()
        .match(/^(timing|home|travel|routine)\b/)?.[1];
      answer = key ? focused[key] : null;
    }
    self.postMessage({
      answer:
        answer ??
        'I could not connect that question to the plan. Try asking about travel, indoor air or the two outing times.',
    });
  } catch {
    self.postMessage({
      error: 'The on-device model could not load or run. Check the network and available browser storage, then retry.',
    });
  }
};
