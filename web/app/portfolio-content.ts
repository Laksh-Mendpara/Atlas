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
  {
    rank: "2025",
    title: "Amazon ML Summer School",
    event: "Machine learning program",
    result: "Selected participant",
    tone: "blue",
    certificate:
      "https://drive.google.com/file/d/1wR3zSuwFXRJTu1USmnzMwLAkbX1i2ris/view",
  },
];

export const githubProfile = "https://github.com/Laksh-Mendpara";
export const atlasSource = "/atlas-media/source.tar.gz";
export const availability = "Available for full-time roles from June 2027";

export const technicalSkills = [
  ["Languages", "Go, Python, C, C++, Java, Rust, SQL"],
  [
    "Systems and infrastructure",
    "Linux, Kubernetes, Docker, PostgreSQL, Kafka, Redis",
  ],
  [
    "Reliability and performance",
    "Prometheus, OpenTelemetry, load testing, performance profiling",
  ],
] as const;

export const linkedIn = "https://linkedin.com/in/laksh-mendpara/";
export const email = "lakshmendpara4@gmail.com";
export const mobile = { display: "+91 7778894104", dial: "+917778894104" };
export const leetCode = "https://leetcode.com/u/laksh_mendpara/";
export const codeforces = "https://codeforces.com/profile/Laksh_Mendpara";

export const profiles = [
  {
    name: "GitHub",
    handle: "Laksh-Mendpara",
    href: githubProfile,
    icon: "github",
  },
  {
    name: "LinkedIn",
    handle: "laksh-mendpara",
    href: linkedIn,
    icon: "linkedin",
  },
  {
    name: "LeetCode",
    handle: "laksh_mendpara",
    href: leetCode,
    icon: "leetcode",
  },
  {
    name: "Codeforces",
    handle: "Laksh_Mendpara",
    href: codeforces,
    icon: "codeforces",
  },
] as const;

export const experience = [
  {
    company: "Google",
    logo: "google" as const,
    role: "Software Engineering Intern · AI and Computing",
    dates: "May – Jul 2026",
    context:
      "Built a root-cause analysis system for VM performance regressions, with automated alerts for anomalous benchmark readings.",
    decisions: [
      "Narrowed performance regressions to candidate benchmark groups, then ran statistical tests on individual VMs to pinpoint where the regression appeared. Precomputed network and cell metadata to bring interactive root-cause analysis to 1.75 s.",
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
    logo: "rimloo" as const,
    role: "Software Engineer Intern",
    dates: "Dec 2025 – Mar 2026",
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
    logo: "nyx" as const,
    role: "Software Developer Intern",
    dates: "Mar – Oct 2025",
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
export type TechnicalNote = readonly [topic: string, text: string];

export type Project = {
  title: string;
  category: ProjectCategory;
  dates: string;
  featured?: boolean;
  summary: string;
  evidence: string;
  signals: TechnicalNote[];
  tools: string[];
  links: { label: string; href: string }[];
};

export const projects: Project[] = [
  {
    title: "Real-Time Transaction Fraud Detection",
    featured: true,
    category: "Systems",
    dates: "Oct 2025 – Jan 2026",
    summary:
      "Real-time transaction risk scoring that combines rolling behavior, graph analytics, and an online ML ensemble.",
    evidence:
      "~70,000 simulated transactions/min · ~40 ms latency in team tests",
    signals: [
      [
        "Delivery guarantees",
        "Exactly-once recovery across restarts and rebalances using idempotent Kafka writes and atomic state/offset checkpoints.",
      ],
      [
        "Streaming pipeline",
        "Debezium streams PostgreSQL changes through Kafka. Pathway builds rolling transaction features, snapshots state to S3, and sends invalid events to a dead-letter queue.",
      ],
      [
        "Graph features",
        "Neo4j computes PageRank, betweenness centrality, neighborhood density, and Louvain communities. These signals capture how accounts and transactions relate across the network.",
      ],
      [
        "Online scoring",
        "A River ensemble scores the combined features, and a logistic meta-classifier combines its outputs. Analyst feedback updates the models incrementally as fraud patterns change.",
      ],
    ],
    tools: ["Kafka", "Debezium", "Pathway", "PostgreSQL", "Neo4j", "River"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/xyphoes0727/FraudDetection",
      },
    ],
  },
  {
    title: "FileNest",
    featured: true,
    category: "Systems",
    dates: "Jun – Sep 2025",
    summary:
      "Distributed semantic file search across a ten-peer Kademlia network.",
    evidence:
      "<100 ms search latency and 15–20 files/s indexing in team benchmarks",
    signals: [
      [
        "Distributed index",
        "Four-level embedding index assigns clusters to peers through a Kademlia DHT; weighted centroids update as files arrive.",
      ],
      [
        "Search",
        "Cosine pruning skips irrelevant branches; search and indexing benchmarked across a ten-node mesh.",
      ],
    ],
    tools: ["Go", "libp2p", "Kademlia DHT", "Embeddings"],
    links: [
      {
        label: "GitHub",
        href: "https://github.com/siddhantgahankari/FileNest",
      },
    ],
  },
  {
    title: "Sovereign SQL Engine",
    featured: true,
    category: "Systems",
    dates: "Feb – May 2026",
    summary:
      "Natural-language SQL with GPU workers that scale to zero when idle.",
    evidence: "$0/hr idle GPU compute · 1.8–2.1 s snapshot restore",
    signals: [
      [
        "Schema and routing",
        "Pinecone schema retrieval + four-hop Neo4j foreign-key traversal; Phi-4 routes to Qwen3 behind a read-only SQL firewall.",
      ],
      [
        "Serving",
        "GPU workers scale to zero ($0/hr idle); Modal snapshots restore in 1.8–2.1 s. LMCache/Redis reuse KV state; SSE replays cached events in <10 ms.",
      ],
      [
        "Throughput",
        "50–80 concurrent streams per instance; separate 8-thread Q4 benchmark raised Phi-1.5 from 2.13 to 12.79 tokens/s.",
      ],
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
    title: "AlpShell",
    featured: true,
    category: "Systems",
    dates: "Feb – Apr 2025",
    summary:
      "A Unix shell with live lexer diagnostics, quoted completion, and process control.",
    evidence: "0.05–0.25 ms per edit in a 1,000-edit redisplay benchmark",
    signals: [
      [
        "Live diagnostics",
        "Lexer byte offsets drive quoted completion and live pipe/quote/redirection diagnostics through Readline redisplay.",
      ],
      [
        "Process control",
        "Five-person team built POSIX pipelines (fork/execvp/pipe/dup2) and reaped background jobs with SIGCHLD/waitpid.",
      ],
    ],
    tools: ["C++11", "POSIX", "GNU Readline", "CMake"],
    links: [
      { label: "GitHub", href: "https://github.com/AayushBade14/AlpShell" },
    ],
  },
  {
    title: "WARP x Metafusion",
    featured: true,
    category: "Applied ML",
    dates: "Jan – Apr 2025",
    summary:
      "A natural-language MongoDB query engine deployed in collaboration with Metafusion.",
    evidence: "3B model · 16 GB GPU memory · sub-second deployment latency",
    signals: [
      ["Training", "LoRA fine-tuning for structured query generation"],
      [
        "Deployment",
        "Converted the fine-tuned model to GGUF and served it in a llama.cpp container.",
      ],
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
      [
        "World generation",
        "Uses Gemini to generate locations, NPCs, and quests from the player’s free-form prompt. Settings can include outer space, an ocean world, or a dinosaur park.",
      ],
      [
        "Algorithms",
        "Recursive-backtracking maze generation; graph/priority-queue navigation; Connect Four AI with minimax and alpha–beta pruning.",
      ],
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
      [
        "Training in C",
        "Implemented 16- and 32-channel 3 × 3 convolution layers with stride 2. Computed filter gradients and updated weights directly in C.",
      ],
      [
        "Evaluation",
        "Binary MNIST loader; 97.42% test accuracy against a 98.22% PyTorch reference.",
      ],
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
      "A football valuation model combining player statistics, position, squad fit, and team chemistry.",
    evidence:
      "<US$100K average player-value error · 2023 FIFA match-prediction dataset",
    signals: [
      [
        "Valuation features",
        "Used position-aware player similarity, squad fit, and team chemistry to capture how a player fits alongside teammates.",
      ],
      [
        "Pipeline",
        "PyTorch valuation pipeline with an interactive Streamlit prototype",
      ],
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

export const featuredProjects = projects.filter(({ featured }) => featured);

export const atlasProject: Project = {
  title: "ATLAS",
  category: "Systems",
  dates: "Live portfolio runtime",
  summary:
    "A Go job scheduler built into this portfolio. Submit jobs, watch Kubernetes scale the worker pool, and trace an interrupted job through recovery.",
  evidence:
    "10,000 jobs completed at 129.1 jobs/s in a single-node reference run",
  signals: [
    [
      "Recovery",
      "PostgreSQL leases and attempt epochs fence stale workers after a job is reclaimed.",
    ],
    ["Scaling", "KEDA turns queue depth into Kubernetes worker replicas."],
  ],
  tools: ["Go", "Kubernetes", "PostgreSQL", "KEDA", "OpenTelemetry"],
  links: [
    { label: "Overview", href: "/#atlas" },
    { label: "Run jobs", href: "/atlas" },
    { label: "Watch recovery", href: "/atlas/demo" },
  ],
};

export const research = [
  {
    title: "DiNoT",
    subtitle: "Directional Noise Transport",
    dates: "Oct 2025 – Jun 2026",
    summary:
      "Trace-constrained transport of the initial diffusion noise, guided by region-level visual-question answers.",
    findings: [
      [
        "Region-level scoring",
        "Decomposed prompts into entity-level checks, scored Grounded SAM regions with localized visual question answering, and backpropagated the scores to the initial latent.",
      ],
      [
        "Noise transport",
        "Resampled the latent from a Gaussian whose covariance concentrates variance along that gradient. A rank-one directional term with a trace constraint preserves total variance, and the analysis bounds KL divergence from the original prior.",
      ],
      [
        "Evaluation",
        "Improves entity placement at inference time without model fine-tuning; evaluated on GenEval, DrawBench, and PartiPrompts.",
      ],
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
    publication: "First-author manuscript submitted to IJCV",
    advisor: {
      name: "Angshuman Paul",
      scholar: "https://scholar.google.com/citations?user=uPdXm3gAAAAJ",
    },
    href: "https://github.com/Dinot887/DiNoT",
  },
  {
    title: "DiSMEC",
    subtitle: "Extreme Multi-Label Classification",
    dates: "Oct 2024 – Apr 2025",
    summary:
      "A benchmark of feature compression for sparse classifiers with tens of thousands of labels.",
    findings: [
      [
        "Feature compression",
        "Used hierarchical balanced spherical k-means to group sparse features and benchmarked the compressed representations against the DiSMEC baseline.",
      ],
      [
        "Evaluation",
        "Compared clusterwise summation and PCA on Eurlex-4K and Wiki10-31K. Summation reduced classifier training time relative to PCA at both tested cluster sizes.",
      ],
    ],
    evidence: [
      { value: "30,938", label: "Labels in the largest benchmark" },
      { value: "101,938", label: "Input features in the largest benchmark" },
    ],
    advisor: {
      name: "Yashaswi Verma",
      scholar: "https://scholar.google.com/citations?user=xVdj0xUAAAAJ",
    },
    href: "https://github.com/Laksh-Mendpara/dismecpp",
  },
] satisfies {
  title: string;
  subtitle: string;
  dates: string;
  summary: string;
  findings: TechnicalNote[];
  evidence: { value: string; label: string }[];
  publication?: string;
  advisor: { name: string; scholar: string };
  href: string;
}[];
