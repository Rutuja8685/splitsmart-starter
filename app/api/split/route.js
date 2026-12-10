import { GoogleGenAI } from '@google/genai';

export async function POST(req) {
  try {
    const { sentence } = await req.json();
    if (!process.env.GEMINI_API_KEY) {
      return Response.json({ error: 'GEMINI_API_KEY is missing' }, { status: 500 });
    }
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const prompt =
      'You turn a plain-English expense sentence into a bill split. ' +
      'Return ONLY strict JSON with these keys: amount (number, the total), ' +
      'people (whole number, total people sharing the cost), each (number, amount per person rounded to 2 decimals), ' +
      'description (short 1-3 word label). No markdown, no extra words.\n' +
      'Rules:\n' +
      '- Keep "description" short (1-3 words, e.g. "dinner", "cab", "coffee", "groceries", "movie"), never the full sentence or filler words like "had", "for", or "split".\n' +
      '- "split with N friends" or "with N others" means 1 + N people total (e.g. "split with 2 friends" -> people: 3).\n' +
      '- "just me" or solo phrasing means people: 1.\n' +
      '- "N of us" or "split N ways" means people: N.\n' +
      '- If no amount is mentioned, return amount: 0, people: 1, each: 0.\n' +
      'Examples:\n' +
      '- "me, raj and priya had dinner for 1200" -> {"amount":1200,"people":3,"each":400,"description":"dinner"}\n' +
      '- "900 cab, split with 2 friends" -> {"amount":900,"people":3,"each":300,"description":"cab"}\n' +
      '- "coffee 300, just me" -> {"amount":300,"people":1,"each":300,"description":"coffee"}\n' +
      '- "1500 for groceries, 4 of us" -> {"amount":1500,"people":4,"each":375,"description":"groceries"}\n' +
      '- "paid 600 for the movie, split 3 ways" -> {"amount":600,"people":3,"each":200,"description":"movie"}\n\n' +
      'Sentence: "' + sentence + '"';
    // The free AI can be busy — try up to 3 times before giving up.
    let response;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: prompt,model: 'gemini-3.5-flash-lite',
          config: { responseMimeType: 'application/json' },
        });
        break;
      } catch (e) {
        if (attempt === 3) throw e;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
    const text = (response.text || '').trim().replace(/^```json\s*|\s*```$/g, '');
    return Response.json(JSON.parse(text));
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}