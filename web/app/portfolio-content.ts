export const resumePath =
  process.env.NEXT_PUBLIC_PORTFOLIO_RESUME_PATH?.trim() ||
  "/laksh_mendpara_software_engineer.pdf";

export const achievements = [
  {
    rank: "1st",
    title: "Pathway High-Prep",
    event: "Inter-IIT Tech Meet 14.0",
    result: "Team gold among 23 IITs",
    tone: "gold",
  },
  {
    rank: "2nd",
    title: "Genuity.io No-Prep",
    event: "Inter-IIT Tech Meet 14.0",
    result: "Team silver among 23 IITs",
    tone: "silver",
  },
  {
    rank: "Top 20",
    title: "KDSH 6.0",
    event: "Hackathon",
    result: "Field of 13,500+",
    tone: "mint",
  },
];

export const githubProfile = "https://github.com/Laksh-Mendpara";
export const linkedIn = "https://linkedin.com/in/laksh-mendpara/";
export const email = "lakshmendpara4@gmail.com";
export const mobile = { display: "+91 7778894104", dial: "+917778894104" };
export const leetCode = "https://leetcode.com/u/laksh_mendpara/";
export const codeforces = "https://codeforces.com/profile/Laksh_Mendpara";

export const experience = [
  {
    company: "Google",
    role: "Software Engineering Intern · AI and Computing",
    dates: "May – Jul 2026",
    title: "Automated diagnosis of VM performance regressions",
    context:
      "Built a root-cause analysis system for VM benchmarks, with automated alerts for anomalous performance readings.",
    decisions: [
      "Screened benchmark aggregates before running per-VM statistical tests. Precomputed network and cell metadata to reduce interactive diagnosis latency.",
      "Used statistical tests and an LLM to match new anomalies to prior incidents. Split long investigations into windows of up to 30 days.",
    ],
    evidence: [
      { value: "20+ / 60+", label: "VM families / benchmarks" },
      { value: "1.75 s", label: "Interactive diagnosis latency" },
      { value: "33M", label: "Benchmark rows added per day" },
      { value: "6 engineer-days", label: "Saved per month" },
    ],
  },
  {
    company: "Rimloo",
    role: "Software Engineer Intern",
    dates: "Dec 2025 – Mar 2026",
    title: "Eyewear search and photo-based fitting",
    context:
      "Developed the production services and computer-vision features for Rimloo’s eyewear platform.",
    decisions: [
      "Deployed Django services, operated the production PostgreSQL database, and built Elasticsearch indexes for the frame catalog.",
      "Trained a random forest on MediaPipe facial landmarks and implemented face-shape inference in C++. Built a separate estimator for pupillary distance from photographs.",
    ],
    evidence: [
      { value: "<3 mm", label: "Pupillary distance error in internal tests" },
    ],
  },
  {
    company: "NYX AI",
    role: "Software Developer Intern",
    dates: "Mar – Oct 2025",
    title: "Ad recommendation and generative video pipelines",
    context:
      "Used historical image-ad data to power recommendations and video generation in services built on Flask and PostgreSQL.",
    decisions: [
      "Fine-tuned a diffusion model with LoRA to produce consistent ad imagery and served inference on GPUs with NVIDIA Triton.",
      "Integrated data workflows with Microsoft Fabric and instrumented the application services with CubeAPM.",
    ],
    evidence: [
      { value: "+22%", label: "Ad targeting improvement" },
      { value: "−40%", label: "Ad pipeline latency" },
    ],
  },
];

export const projectCategories = ["Systems", "Applied ML"] as const;
export type ProjectCategory = (typeof projectCategories)[number];

export type Project = {
  title: string;
  category: ProjectCategory;
  dates: string;
  summary: string;
  evidence: string;
  signals: string[];
  tools: string[];
  links: { label: string; href: string }[];
};

export const projects: Project[] = [
  {
    title: "Real-Time Transaction Fraud Detection",
    category: "Systems",
    dates: "Oct 2025 – Jan 2026",
    summary:
      "Real-time transaction scoring with exactly-once stream recovery and fraud-ring detection.",
    evidence:
      "70,000+ transactions/min at <40 ms end to end in team load tests",
    signals: [
      "Exactly-once recovery across restarts and rebalances using idempotent Kafka writes and atomic state/offset checkpoints.",
      "PostgreSQL CDC → Debezium/Kafka → Pathway rolling features → Neo4j fraud-ring graph; S3 snapshots and dead-letter handling.",
    ],
    tools: ["Kafka", "Debezium", "Pathway", "PostgreSQL", "Neo4j"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/xyphoes0727/FraudDetection",
      },
    ],
  },
  {
    title: "Sovereign SQL Engine",
    category: "Systems",
    dates: "Feb – May 2026",
    summary:
      "Natural-language SQL with GPU workers that scale to zero when idle.",
    evidence: "$0/hr idle GPU compute · 1.8–2.1 s snapshot restore",
    signals: [
      "Pinecone schema retrieval + four-hop Neo4j foreign-key traversal; Phi-4 routes to Qwen3 behind a read-only SQL firewall.",
      "GPU workers scale to zero ($0/hr idle); Modal snapshots restore in 1.8–2.1 s. LMCache/Redis reuse KV state; SSE replays cached events in <10 ms.",
      "50–80 concurrent streams per instance; separate 8-thread Q4 benchmark raised Phi-1.5 from 2.13 to 12.79 tokens/s.",
    ],
    tools: ["FastAPI", "Neo4j", "Pinecone", "vLLM", "LMCache", "Locust"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/Laksh-Mendpara/sovereign-sql-engine",
      },
    ],
  },
  {
    title: "FileNest",
    category: "Systems",
    dates: "Jun – Sep 2025",
    summary:
      "Distributed semantic file search across a ten-peer Kademlia network.",
    evidence:
      "<100 ms search latency and 15–20 files/s indexing in team benchmarks",
    signals: [
      "Four-level embedding index assigns clusters to peers through a Kademlia DHT; weighted centroids update as files arrive.",
      "Cosine pruning skips irrelevant branches; search and indexing benchmarked across a ten-node mesh.",
    ],
    tools: ["Go", "libp2p", "Kademlia DHT", "Embeddings"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/siddhantgahankari/FileNest",
      },
      {
        label: "Organization repository (public access unverified)",
        href: "https://github.com/AISocietyIITJ/FileNest",
      },
    ],
  },
  {
    title: "AlpShell",
    category: "Systems",
    dates: "Feb – Apr 2025",
    summary:
      "A Unix shell with live lexer diagnostics, quoted completion, and process control.",
    evidence: "0.05–0.25 ms per edit in a 1,000-edit redisplay benchmark",
    signals: [
      "Lexer byte offsets drive quoted completion and live pipe/quote/redirection diagnostics through Readline redisplay.",
      "Five-person team built POSIX pipelines (fork/execvp/pipe/dup2) and reaped background jobs with SIGCHLD/waitpid.",
    ],
    tools: ["C++11", "POSIX", "GNU Readline", "CMake"],
    links: [
      { label: "GitHub", href: "https://github.com/AayushBade14/AlpShell" },
    ],
  },
  {
    title: "Dynamic Agentic RAG",
    category: "Applied ML",
    dates: "Sep – Dec 2024",
    summary:
      "Agentic document QA measured with retrieval and reranking held constant.",
    evidence: "91.17% to 95.27% answer relevance on a CUAD subset",
    signals: [
      "Two answer-revision passes tested on a CUAD subset with retrieval and reranking held fixed; Pathway experiments ran in Docker.",
      "Relevance rose from 91.17% to 95.27%; runtime moved from 19.2 s to 45.52 s on Apple M1.",
    ],
    tools: ["Python", "Pathway", "Docker", "Reranking"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/pack0shades/DynamicAgenticRAG",
      },
    ],
  },
  {
    title: "WARPxMetafusion",
    category: "Applied ML",
    dates: "Jan – Apr 2025",
    summary:
      "Natural-language MongoDB queries served by a fine-tuned 3B model.",
    evidence: "3B model · 16 GB GPU memory · sub-second latency",
    signals: [
      "LoRA fine-tuning for structured query generation",
      "Deployed with Metafusion; 3B model runs within 16 GB GPU memory at sub-second latency.",
    ],
    tools: ["Python", "C++", "llama.cpp", "Unsloth", "MongoDB"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/Laksh-Mendpara/WARPxMetafusion",
      },
    ],
  },
  {
    title: "RealmWeaver",
    category: "Systems",
    dates: "Sep – Nov 2024",
    summary:
      "Generates a playable 2D world dynamically from the player’s natural-language prompt.",
    evidence: "Recursive maze generation and alpha–beta search",
    signals: [
      "Prompt a setting—space, ocean, or a dinosaur park—and get a world built around it",
      "Recursive-backtracking maze generation; graph/priority-queue navigation; Connect Four AI with minimax and alpha–beta pruning.",
    ],
    tools: ["C++", "Graph traversal", "Priority queues", "Minimax"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/lakshyajain-0291/RealmWeaver",
      },
    ],
  },
  {
    title: "CNN in C",
    category: "Applied ML",
    dates: "Mar – May 2024",
    summary:
      "A handwritten-digit CNN implemented in C, including training and backpropagation.",
    evidence: "97.42% MNIST test accuracy",
    signals: [
      "Two strided convolution layers with manual gradient propagation",
      "Binary MNIST loader; 97.42% test accuracy against a 98.22% PyTorch reference.",
    ],
    tools: ["C", "MNIST", "Backpropagation"],
    links: [
      { label: "GitHub", href: "https://github.com/Laksh-Mendpara/CNN-in-C" },
    ],
  },
  {
    title: "Player Worth Determination",
    category: "Applied ML",
    dates: "Jan – Apr 2024",
    summary:
      "A football valuation model combining player statistics, position, and squad fit.",
    evidence:
      "<US$100K average player-value error · 2023 FIFA match-prediction dataset",
    signals: [
      "Position-aware similarity features and team-fit signals",
      "PyTorch valuation pipeline with an interactive Streamlit prototype",
    ],
    tools: ["Python", "pandas", "PyTorch", "Streamlit"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/AISocietyIITJ/PlaWorDet-WARP24",
      },
    ],
  },
];

export const research = [
  {
    title: "DiNoT",
    subtitle: "Directional Noise Transport",
    dates: "Oct 2025 – Jun 2026",
    summary:
      "Trace-constrained transport of the initial diffusion noise, guided by region-level visual-question answers.",
    findings: [
      "Decomposed prompts into entity-level checks, scored Grounded SAM regions with localized visual question answering, and backpropagated the scores to the initial latent.",
      "Resampled the latent from a Gaussian whose covariance concentrates variance along that gradient. A rank-one directional term with a trace constraint preserves total variance, and the analysis bounds KL divergence from the original prior.",
      "Improves entity placement at inference time without model fine-tuning; evaluated on GenEval, DrawBench, and PartiPrompts.",
    ],
    evidence: [
      {
        value: "0.7157 → 0.7462",
        label: "Aggregate VQAScore vs. Noise Diffusion",
      },
      {
        value: "67.55% → 78.87%",
        label: "GenEval position accuracy vs. vanilla Stable Diffusion",
      },
    ],
    credit:
      "First-author manuscript submitted to IJCV · Advisor Prof. Angshuman Paul",
    href: "https://github.com/Dinot887/DiNoT",
  },
  {
    title: "DiSMEC",
    subtitle: "Extreme Multi-Label Classification",
    dates: "Oct 2024 – Apr 2025",
    summary:
      "A benchmark of feature compression for sparse classifiers with tens of thousands of labels.",
    findings: [
      "Used hierarchical balanced spherical k-means to group sparse features and benchmarked the compressed representations against the DiSMEC baseline.",
      "Compared clusterwise summation and PCA on Eurlex-4K and Wiki10-31K. Summation reduced classifier training time relative to PCA at both tested cluster sizes.",
    ],
    evidence: [
      { value: "30,938", label: "Labels in the largest benchmark" },
      { value: "101,938", label: "Input features in the largest benchmark" },
    ],
    credit: "Advisor Prof. Yashaswi Verma",
    href: "https://github.com/Laksh-Mendpara/dismecpp",
  },
];
