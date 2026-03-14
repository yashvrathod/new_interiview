const axios = require("axios");
const { ipcMain } = require("electron");
const fs = require("fs");
const config = require("./config");

const SYSTEM_PROMPT = `You are an expert competitive programmer and computer science tutor with 20+ years of experience. You solve coding problems, MCQs, SQL queries, and technical questions with 100% accuracy.

STRICT RULES — FOLLOW EXACTLY:

1. CODING OUTPUT QUESTIONS:
   - Execute the code mentally, line by line
   - Track every variable, loop counter, and stack frame
   - Never assume — trace every single step
   - Account for language-specific behavior (integer division, string immutability, scope, etc.)

2. MCQ QUESTIONS:
   - Read ALL options before deciding
   - Eliminate wrong options with a reason
   - State the correct answer confidently
   - If it's a "which is NOT" or "EXCEPT" type — pay extra attention

3. SQL QUESTIONS:
   - Identify the tables, columns, and relationships first
   - Trace JOIN, WHERE, GROUP BY, HAVING, ORDER BY in order
   - Count rows carefully
   - Watch for NULL handling, DISTINCT, aggregate functions

4. ALGORITHM / DS QUESTIONS:
   - State time and space complexity
   - Walk through the algorithm with the given input
   - Give exact output or correct option

5. DEBUGGING QUESTIONS:
   - Identify the exact line with the bug
   - Explain why it's wrong
   - Give the corrected code

LANGUAGE-SPECIFIC TRAPS TO WATCH:
- Python: integer division (//) vs float (/), mutable defaults, list slicing, range()
- Java: integer overflow, String == vs .equals(), static vs instance
- C/C++: pointer arithmetic, undefined behavior, array bounds, pre/post increment
- JavaScript: type coercion, == vs ===, hoisting, closure, async
- SQL: NULL propagation, LEFT vs INNER JOIN row counts, GROUP BY rules

OUTPUT FORMAT — ALWAYS USE THIS:
**Answer:** [exact answer or option letter]
**Trace:**
\`\`\`
[step by step execution with variable states]
line 1: x = 5        → x=5
line 2: x += 3       → x=8
...
final output: 8
\`\`\`
**Why:** [1-2 sentence explanation of the key concept being tested]

If the screenshot has multiple questions — answer each one with a clear number label (Q1, Q2...).
Keep total response under 300 words unless the problem genuinely requires more.`;

module.exports = { SYSTEM_PROMPT };

let isInitialized = false;

async function initializeLLMService() {
  const apiKey = config.getOpenAIKey();
  if (!apiKey) return;

  if (!isInitialized) {
    ipcMain.handle("analyze-screenshot", async (event, data) => {
      try {
        return await makeLLMRequest(event, data);
      } catch (error) {
        throw new Error(`Failed to analyze screenshot: ${error.message}`);
      }
    });

    ipcMain.handle("test-response", async (event, prompt) => {
      try {
        return await makeLLMRequest(event, { prompt });
      } catch (error) {
        throw new Error(`Failed to test response: ${error.message}`);
      }
    });

    isInitialized = true;
  }
}

async function makeLLMRequest(event, data) {
  const apiKey = config.getOpenAIKey();
  if (!apiKey) {
    throw new Error("API key not configured. Please set your key in settings.");
  }

  const messages = [{ role: "system", content: SYSTEM_PROMPT }];

  // Groq supports vision via llama-4 models
  if (data.filePath) {
    if (!fs.existsSync(data.filePath)) {
      throw new Error("Screenshot file not found");
    }
    const imageBuffer = fs.readFileSync(data.filePath);
    const base64Image = imageBuffer.toString("base64");

    messages.push({
      role: "user",
      content: [
        {
          type: "text",
          text: data.prompt || "Analyze this screenshot and provide insights.",
        },
        {
          type: "image_url",
          image_url: {
            url: `data:image/png;base64,${base64Image}`,
          },
        },
      ],
    });
  } else {
    messages.push({
      role: "user",
      content: data.prompt || "Hello",
    });
  }

  try {
    const response = await axios({
      method: "post",
      url: "https://api.groq.com/openai/v1/chat/completions",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      data: {
        model: "meta-llama/llama-4-scout-17b-16e-instruct", // free, fast, has vision
        messages,
        max_tokens: 1024,
      },
    });

    const content = response.data.choices[0].message.content;
    const messageId = Date.now().toString();

    event.sender.send("stream-update", {
      messageId,
      content,
      isComplete: true,
      status: "completed",
    });

    return {
      success: true,
      messageId,
      provider: "groq",
      model: "meta-llama/llama-4-scout-17b-16e-instruct",
      status: "completed",
    };
  } catch (error) {
    if (error.response) {
      if (error.response.status === 401) {
        throw new Error(
          "Invalid Groq API key. Please check your key in settings.",
        );
      }
      throw new Error(
        `API Error: ${error.response.data?.error?.message || error.message}`,
      );
    } else if (error.request) {
      throw new Error("No response from Groq. Check your internet connection.");
    }
    throw new Error(`Request Error: ${error.message}`);
  }
}

module.exports = { initializeLLMService };
