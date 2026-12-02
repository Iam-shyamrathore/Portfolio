---
title: "Amazon Ergo, read past the launch post"
description: "A technical review of Amazon's 1.1T open-weights coding model: the config file, the benchmarks Amazon ran itself, what independent tests found, the real cost per task, and the license clauses the blog leaves out."
date: "2026-12-02"
category: "AI models"
draft: false
---
Amazon released Ergo on 1 December 2026, at re:Invent. It is a 1.1-trillion-parameter mixture-of-experts model built for coding and agents, with open weights on Hugging Face and a $1 / $3 per million token price on Bedrock.

The launch claims are big. Andy Jassy wrote that it is "stronger than any of the other open weights models" and that it finishes a software task in 14.3 minutes for $1.41, about 3.5 times faster than Opus 5.5 at a tenth of the cost.

I spent a day reading everything I could find: the model card, `config.json`, the reference code in transformers, the license, the EU training-data summary, the Bedrock docs, the vLLM and SGLang serving guides, Artificial Analysis's independent runs, and about 500 Hacker News comments. This is what holds up, what doesn't, and what nobody is talking about yet.

## The short version

- **It is the best US open-weights model, not the best open-weights model.** Artificial Analysis scores it 38 on its Intelligence Index, #2 of 35 open models. Kimi K3.1 Pro scores 47. In Amazon's own benchmark table, Kimi wins 8 of 12 rows.
- **It is very fast and cheap per task**, but less dramatically than the launch post says. Independent numbers put it about 3x faster and 6x cheaper than Opus 5.5 (max), not 3.5x and 10x.
- **It trails the current frontier by a wide margin.** On Amazon's own held-out coding benchmark it scores 65.4. Opus 5.5 scores 85.3. On the long-horizon benchmark it is 20.5 against 60.1.
- **The architecture is more interesting than people think.** Three of every four layers only look at the last 512 tokens, which is why a 1M context is cheap to serve.
- **The license has two clauses the blog summary skips**, including a $20M revenue cap for anyone selling it as an API.
- **You cannot run it on a desk yet.** The smallest official setup is four GB300s. Every "Mac Studio" number online today is an estimate.

## What Amazon shipped

| | |
| --- | --- |
| Developer | Amazon Frontier Model Research (FMR) |
| Parameters | 1.1T total, 55B active per token |
| Experts | 256 routed (8 active per token) + 1 shared |
| Context / max output | 1M tokens / 128K tokens |
| Modality | Text only. "Ergo cannot read images, screenshots, or diagrams in this release" |
| Weights | MXFP4 (626 GB), MXFP8 (1.17 TB), BF16 (2.22 TB), ungated |
| Training data | More than 10T tokens, web crawl Nov 2023 to May 2026, plus synthetic data from Nova 2 Lite and Nova Premier |
| Bedrock price | $1.00 input / $3.00 output per 1M tokens, $0.03 cached input |

There is no paper and no tech report. The model card calls the safety report "forthcoming". So the only way to understand the model is to read its files.

## The architecture, read from config.json

The launch post says "mixture-of-experts transformer" and stops. The config and the `modeling_ergo.py` reference code say a lot more.

**Hybrid attention, 3 local layers to 1 global.** The model has 64 layers. `local_attention_window: 512` and `global_attention_every_n_layers: 4` mean 48 layers use sliding-window attention over the last 512 tokens, and 16 layers attend to everything. The global layers use no positional encoding at all (NoPE). Only the sliding layers use RoPE.

This is the detail that makes the 1M context practical. The memory a model needs per token of context (the KV cache) only grows in the 16 global layers:

- 16 layers × 2 (keys and values) × 8 KV heads × 128 dims × 2 bytes = **64 KiB per token**
- At 1M tokens that is about **64 GiB** for one sequence in BF16, or 32 GiB in FP8
- The 48 sliding layers add only about 100 MB, no matter how long the context gets

A dense-attention model of the same shape would need four times that. Interleaving local and global layers is not a new idea, but it is the right one for long agent sessions.

**Simpler experts than usual.** Each expert is a two-matrix MLP with a squared-ReLU activation (`relu2`), not the three-matrix SwiGLU most modern models use. That is why the parameter count lands where it does:

- 63 MoE layers × 256 experts × 2 matrices × 8192 × 4096 ≈ 1.08T expert parameters
- Plus attention (~9.7B), shared experts (~8.5B), one dense first layer and untied embeddings (~4.3B)
- Total ≈ 1.105T, active ≈ 55B. Both match Amazon's numbers.

With SwiGLU experts the same layout would be about 1.6T.

**DeepSeek-style routing.** `moe_routing_method: sigmoid_topk` with `moe_load_balance_strategy: deepseek`: a sigmoid router with a learned bias for load balancing instead of an auxiliary loss, top-8 experts, scaled by √8. Each block also has norms before and after both attention and the MLP, plus a learned residual gate.

**A 262K-token vocabulary**, about twice the size of most recent models. Bigger vocabularies mean fewer tokens per line of code, which helps both speed and cost.

One Hacker News commenter called it "a Toyota Corolla" of a model. I'd say none of the parts are new, but the combination is deliberate: every choice trades a little quality for speed and cheap long context.

## How it was trained

![Amazon's launch post: Ergo was pretrained on GPU clusters and post-trained on a mix of accelerators including Trainium](/blog/amazon-ergo/amazon-blog-gpu-pretraining.webp)

*Source: [Introducing Amazon Ergo](https://www.aboutamazon.com/amazon-ergo), Amazon, 1 Dec 2026.*

A lot of posts on X said Ergo was "made on Amazon's own chips". Amazon's own blog says otherwise: pretraining ran on GPU clusters, and only post-training used "a mix of accelerators, including Trainium". Trainium's big role is serving it on Bedrock.

Two other training claims stand out:

- **96% goodput** through pretraining on a "fault-tolerant and bitwise deterministic" stack, built from scratch in 11 months.
- **A scaling-law prediction that landed.** Before training finished, Amazon's scaling law predicted a loss of 0.1562 nats per byte on held-out code. The model reached 0.1559. On documents it predicted 0.4311 and reached 0.4301. Amazon also says the base model is 19.6 times as compute-efficient as Kimi K2 Base on code, but that is measured on two private datasets, so nobody else can check it.

## The benchmarks Amazon published

![Amazon Ergo evaluation table from the Hugging Face model card](/blog/amazon-ergo/hf-eval-table.webp)

*Source: [Amazon-FMR/Ergo model card](https://huggingface.co/Amazon-FMR/Ergo), Hugging Face. Bold marks the best open-weights score in each row. † marks results from an independent public leaderboard; every unmarked cell is Amazon's own run.*

Read the bold cells. Ergo leads on the three internal FMR-Bench rows and on FrontierSWE v2. Kimi K3.1 Pro, a Chinese open-weights model, leads on the other eight:

| Benchmark | Ergo | Kimi K3.1 Pro |
| --- | --- | --- |
| DeepSWE (pass@1) | 74.2 | **77.9** |
| Terminal-Bench 4.0 | 46.2 | **63.3** |
| ProgramBench | 23.5 | **24.1** |
| Terminal-Bench Science 0.1 | 21.3 | **35.7** |
| FrontierML | 24.5 | **29.6** |
| AutomationBench-AA | 70.0 | **73.3** |
| GDPval-AA | 86.2 | **89.0** |
| Briefcase-AA (Elo) | 1615 | **1672** |

So Amazon's precise claim, "first among U.S. open-weights models on all seven coding benchmarks we report", is true. Jassy's shorter version, "stronger than any of the other open weights models", is not.

The blog version of the same table adds closed models. That is where the gap shows:

| Benchmark (Amazon's runs) | Ergo | Opus 5.5 | GPT-6 Astra | Fable 5.2 |
| --- | --- | --- | --- | --- |
| FMR AI SWE (held out) | 65.4 | 85.3 | 80.8 | 78.7 |
| FMR Ultra Long Horizon | 20.5 | 60.1 | 44.9 | 72.6 |
| FMR Code Quality | 32.1 | 49.6 | 45.2 | 51.6 |
| DeepSWE | 74.2 | 71.3 | 71.2 | 75.2 |

Ergo beats the previous closed generation (GPT-5.5 at 55.3 and Opus 4.8 at 40.8 on AI SWE). It does not beat the current one, except on DeepSWE in Amazon's own run.

What's missing matters too. There is no SWE-bench Verified, GPQA, AIME, LiveCodeBench, MMLU-Pro or HLE score anywhere. The model card warns users to "expect lower relative scores on general knowledge and scientific reasoning benchmarks."

## What independent testing found

![Artificial Analysis Intelligence Index with Amazon Ergo at 38](/blog/amazon-ergo/aa-intelligence-index.webp)

*Source: [Artificial Analysis on X](https://x.com/ArtificialAnlys/status/2127880592868229498), 1 Dec 2026.*

Artificial Analysis ran Ergo through its own nine-benchmark index the same day. It scored **38**, level with OpenAI's proprietary GPT-6.1 Terra at medium effort, and seven points clear of the next US open model (Inkling 2 Small at 31). Kimi K3.1 Pro scores 47. The closed frontier sits at 59 to 65.

![Artificial Analysis model page for Amazon Ergo](/blog/amazon-ergo/aa-model-page.webp)

*Source: [Artificial Analysis, Amazon Ergo](https://artificialanalysis.ai/models/amazon-ergo), fetched 2 Dec 2026.*

Three numbers on that page are worth stopping on:

1. **Speed: 279 tokens per second**, measured over five days. Amazon, Jassy and the Bedrock docs all say "over 400". Hacker News users report anywhere from 117 (through OpenRouter) to 340. Nobody independent has measured 400 yet.
2. **Verbosity: 171M output tokens** to run the index, ranked #33 of 35. Artificial Analysis says Ergo uses about **139K output tokens per task**, while GPT-6.1 Terra (medium) reaches the same score with about **11K**.
3. **Cost: $1.67 per task**, at **8.4 minutes** per task.

The second point is the one I'd pay attention to. A low price per token does not mean a low price per task if the model writes twelve times as many tokens.

## The cost-per-task claim, checked

![Amazon's per-task chart comparing Ergo with GPT-6 Astra, Kimi K3.1 Pro, GLM 5.3 and Opus 5.5](/blog/amazon-ergo/amazon-per-task-chart.webp)

*Source: chart posted by [Andy Jassy](https://x.com/ajassy/status/2127848356768837910), 1 Dec 2026.*

Jassy's chart says Ergo takes 14.3 minutes and $1.41 per task on Amazon's AI SWE benchmark, against Opus 5.5 at 49.9 minutes and $14.12. That is where "3.5x faster at a tenth of the cost" comes from (49.9 ÷ 14.3 = 3.49; $14.12 ÷ $1.41 = 10.0).

Two things about that chart:

- **The Opus bars are only in the CEO's post.** The official blog's version of the chart compares Ergo with Kimi only (21.7 minutes, $1.58). Neither publishes the method: number of tasks, harness, hardware, effort level, or whether cost assumes cached input.
- **Independent numbers shrink the gap but keep it real.** On Artificial Analysis's tasks:

| Per task | Ergo | Opus 5.5 (max) | Ratio |
| --- | --- | --- | --- |
| Time | 8.4 min | 25.1 min | ~3.0x faster |
| Cost | $1.67 | $10.04 | ~6.0x cheaper |
| Intelligence Index | 38 | 59 | 21 points lower |

Against Kimi K3.1 Pro on the same index, Ergo is about 4.2x faster (35.3 minutes for Kimi) and 2.2x cheaper ($3.68), which is actually a better result for Amazon than Amazon's own chart shows. Kimi is also 9 points smarter.

My read: Ergo's real advantage is speed per task, not intelligence per dollar. If your agent runs thousands of medium-difficulty tasks a day, that is a meaningful trade. If each task is hard, the 21-point gap to Opus will cost you more in retries than you save.

## What it costs on Bedrock

![Amazon Bedrock pricing table for Amazon Ergo](/blog/amazon-ergo/bedrock-pricing.webp)

*Source: [Bedrock model card: Amazon Ergo](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html). Columns: input, output, cache read and cache write (30-minute TTL) per 1M tokens.*

The fine print:

- **US-only routing costs 10% more** ($1.10 / $3.30). The global route is the $1 / $3 headline price.
- **No in-Region inference.** It only runs through cross-Region routing; every US source Region routes to us-east-2 (Ohio).
- **Batch and Flex are the same price as on-demand.** Most Bedrock models discount batch. This one doesn't.
- **Zero data retention**, on AWS Nitro with "zero operator access", subject to automated abuse detection.
- **Turbo mode** on Trainium3SR (Trainium3 paired with an SRAM-based chip) claims 2,200 tokens per second. It is in limited preview with no price yet.

Third-party hosts on OpenRouter (io.net, Featherless, Morph) match the $1 / $3 price, though Featherless caps context at 262K and output at 32K.

## Running it yourself

The weights are open, but the hardware floor is high.

| Checkpoint | Download | Smallest official setup |
| --- | --- | --- |
| MXFP4 | 626 GB | 4× GB300, or 8× B200 / B300 / GB200 / Vera Rubin |
| MXFP8 | 1.17 TB | 8× GB300 / B300 / GB200 / B200 |
| BF16 | 2.22 TB | 16× GB300 / B300 / GB200 / B200 |

*Source: [SGLang cookbook for Ergo](https://docs.sglang.io/cookbook/autoregressive/Amazon/Ergo). The MXFP4 and MXFP8 kernels need Blackwell-class GPUs or newer.*

The serving stacks were ready on day one:

- **vLLM** (nightly) measured **301.9 tokens per second per user** at batch size 1 on GB300, using the small Ergo-dspark draft model for speculative decoding.
- **SGLang** reports up to **76K tokens per second per GPU** of throughput on Vera Rubin NVL72.
- **llama.cpp** support is an open pull request ([#33485](https://github.com/ggml-org/llama.cpp/pull/33485)), not merged. Its untuned test on 8× RTX Pro 6000 cards generated **23.3 tokens per second**.

![Tom Greenwald's estimates for running Ergo on consumer hardware](/blog/amazon-ergo/tomgreenwald-estimates.webp)

*Source: [Tom Greenwald on X](https://x.com/tomgreenwald/status/2127926178870624613), 2 Dec 2026.*

This is the post behind most of the "runs on your desk" talk. Read the last line: the numbers are "rough estimates assuming a 2-bit quant (~310 GB)", for his own runtime that streams experts from SSD. No 2-bit quant has been published, there is no MLX port, and the GGUF on Hugging Face doesn't load in llama.cpp. Some quick math on why I'd wait for measurements: at 55B active parameters and about 2.5 bits each, every generated token reads roughly 17 GB of weights. Doing that 65 to 100 times a second needs well over 1 TB/s of effective memory bandwidth, unless speculative decoding is doing a lot of the work.

One more correction I've seen repeated: **Ergo-dspark is not a small Ergo.** It is a 3.24B-parameter draft model for speculative decoding. It only works alongside the full model.

## The license: open weights, with strings

![Section 3 of the Amazon Ergo license](/blog/amazon-ergo/license-section-3.webp)

*Source: [LICENSE.md](https://huggingface.co/Amazon-FMR/Ergo/blob/main/LICENSE.md), Amazon-FMR/Ergo on Hugging Face.*

The blog and model card summarize the license as: run it, fine-tune it, modify it, redistribute it, build it into commercial products, "as long as you follow the acceptable use policy." The grant itself really is that broad. But the license also has:

- **Section 3:** if you run a "Model as a Service" business (selling inference or fine-tuning through an API) and your group's revenue passes **US$20 million** in any 12 months, you need a separate agreement with Amazon. Internal use and building it into your own product are exempt.
- **Section 4:** you may not use Ergo to try to reconstruct its training data.
- **The acceptable use policy** bans using it "to intentionally circumvent safety measures or model alignment." Hacker News reads that as a ban on removing refusals. Uncensored forks appeared on Hugging Face within a day anyway.

Section 3 is aimed squarely at large inference providers, which are Bedrock's competitors. Add that there is no training data, no training code and no base model, and the accurate label is "open weights", not open source.

## Why Amazon gave it away

Amazon's stated reasons: customers want control and private prompts, and the US needed a strong open model. Ron Diamant, a vice president in AWS's chip group, told TechCrunch that "time per task and cost per task are the main objective" the team optimized for.

The skeptical reading, put best by [@riferrei](https://x.com/riferrei/status/2127901990298501517), is that open weights are a funnel: almost nobody can run 1.1T parameters, so most usage ends up on Bedrock and Trainium.

The evidence points both ways:

| Supports "funnel" | Cuts against it |
| --- | --- |
| No batch or Flex discount on Bedrock | Pretrained on GPUs, not Trainium |
| $20M cap on rival API providers | Day-one NVIDIA support in vLLM and SGLang |
| Turbo mode only on Trainium3SR | Ungated weights in three precisions |
| Hardware floor of four GB300s | Third-party hosts already match the $1 / $3 price |

I think both are true. Amazon gets a reason for enterprises to try Bedrock, and the open ecosystem gets a genuinely strong US model with a permissive-enough license.

## Who should use it

- **Use it** for high-volume agent work where speed matters: code migrations, test generation, triage, internal tools. Especially if your company can't use Chinese models, or needs zero data retention.
- **Test it against Kimi K3.1 Pro first** if model origin doesn't matter to you. Kimi is smarter on most public benchmarks; Ergo is faster per task.
- **Keep a frontier model** for the hardest, longest tasks. The gap on Ultra Long Horizon (20.5 vs 60.1) is too large to ignore.
- **Measure cost per finished task, not per token.** Ergo's verbosity can erase its per-token discount on short tasks.
- **Don't plan on local hosting yet.** Wait for real quantized measurements.

## Still open

- How were the per-task numbers measured, and where does the Opus comparison come from?
- Under what load does Bedrock hit 400 tokens per second?
- Is the knowledge cutoff May 2026 (Bedrock card) or June 2026 (Hugging Face card)?
- Does the `reasoning_effort` setting on Bedrock really do anything? The model card says reasoning effort is fixed. Simon Willison's test found low and max used almost the same number of tokens.
- When do the safety report and a base model arrive?
- What do LMArena, Epoch and the SWE-bench leaderboard say once they score it?

I'll update this post as independent results come in.

## Sources

- Amazon: [launch blog](https://www.aboutamazon.com/amazon-ergo), [Bedrock model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-ergo-1-0.html), [What's New](https://aws.amazon.com/about-aws/whats-new/2026/11/amazon-ergo-open-weight-foundation-model-amazon-bedrock/)
- Hugging Face: [model card](https://huggingface.co/Amazon-FMR/Ergo), [config.json](https://huggingface.co/Amazon-FMR/Ergo/blob/main/config.json), [license](https://huggingface.co/Amazon-FMR/Ergo/blob/main/LICENSE.md), [training-content summary](https://huggingface.co/Amazon-FMR/Ergo/blob/main/Amazon_Ergo_Public_Summary_of_Training_Content.pdf), [Ergo-dspark](https://huggingface.co/Amazon-FMR/Ergo-dspark)
- Serving: [vLLM recipe](https://recipes.vllm.ai/Amazon-FMR/Ergo), [SGLang cookbook](https://docs.sglang.io/cookbook/autoregressive/Amazon/Ergo), [llama.cpp PR #33485](https://github.com/ggml-org/llama.cpp/pull/33485)
- Independent: [Artificial Analysis model page](https://artificialanalysis.ai/models/amazon-ergo), [Artificial Analysis on X](https://x.com/ArtificialAnlys/status/2127880592868229498)
- Discussion: [Hacker News thread](https://news.ycombinator.com/item?id=50718402), [Andy Jassy](https://x.com/ajassy/status/2127848356768837910), [Tom Greenwald](https://x.com/tomgreenwald/status/2127926178870624613), [Ricardo Ferreira](https://x.com/riferrei/status/2127901990298501517), [Latent Space recap](https://latent.space/p/ainews-amazon-ergo-1-1t-a55b-new-us-open-weights-leader-beating-thinky/)

*Every number here comes from the linked sources as of 2 December 2026. The parameter, KV-cache and bandwidth figures are my own arithmetic from Amazon's published config.*
