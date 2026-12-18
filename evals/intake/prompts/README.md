# Per-model prompt sets (eval only)

Each `<model>.json` replaces the router's and the reader's rules for that model in `scripts/eval-intake.ts --prompts`. The production prompts in `src/` are not changed. Synthetic cases only.

Cap for these runs: `--max-tokens 2048`, `--temperature 0`. "Tokens" = output plus reasoning tokens of all calls in the case (ollama's eval count).

| Model | Final prompt | Reasoning setting | Result on the case it failed | Tokens |
|---|---|---|---|---|
| Ornith 35B | original (no file) | low | passes (round 0 at 2048) | 1935 |
| LFM2.5 8B | original (no file) | low | passes (round 0 at 2048) | 1764 |
| Flint v1.1 | flint.json | low | passes (round 2) | 1072 |
| Nemotron 30B | nemo.json | off | passes (round 3 final check) | 69 |
| LFM2.5 24B | lfm24.json | low | fails after 3 rounds: router keeps re-checking its JSON, no reply inside 2048 | 4096 |
| LFM3 1.7B | lfm3.json | off | fails after 3 rounds: reader quotes the context line ("The person has no weight logged yet.") instead of the words | 206 |
| Gemma 4 26B | gemma26.json | none (not supported) | fails after 3 rounds: reasoning fills the 2048 cap before any reply | 4096 |
| Inkling-2-Mini (Unsloth) | none | - | not a prompt problem: empty output even for "Say hello"; llama.cpp needs --jinja and also returns nothing | - |
| gpt-oss 20B | not taught (as asked) | low | - | - |

Findings the rounds showed:
1. The rules say "the text between the two --- lines", but the built context has no --- lines. Models searched for them.
2. The output field names were only in the schema, not in the prompt. Models guessed them and reasoned about the guess. Example shapes in the prompt fixed this.
3. A value must be written as in the words; one model wrote 70.00000000000001, which the code rejects.
4. Several models re-check their JSON until the cap, so the reply is never written.
