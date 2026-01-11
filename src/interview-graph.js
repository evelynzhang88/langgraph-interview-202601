import { StateGraph, Annotation, END, START } from "@langchain/langgraph";
import { ChatOpenAI } from "@langchain/openai";
import { HumanMessage, AIMessage, SystemMessage } from "@langchain/core/messages";

// ==================== State Definition ====================
export const InterviewState = Annotation.Root({
  // 消息列表
  messages: Annotation({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
  // 当前面试官
  currentInterviewer: Annotation({
    reducer: (_, next) => next,
    default: () => "hr",
  }),
  // 各面试官评价记录
  evaluations: Annotation({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  // 面试官是否完成提问
  interviewerFinished: Annotation({
    reducer: (_, next) => next,
    default: () => false,
  }),
  // 最终结果
  finalResult: Annotation({
    reducer: (_, next) => next,
    default: () => null,
  }),
  // 面试者姓名
  candidateName: Annotation({
    reducer: (_, next) => next,
    default: () => "候选人",
  }),
});

// ==================== LLM Configuration (DeepSeek Only) ====================
const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
const DEEPSEEK_BASE_URL = "https://api.deepseek.com";
const DEEPSEEK_MODEL = process.env.MODEL_NAME || "deepseek-chat";

if (!DEEPSEEK_API_KEY) {
  console.error("❌ 错误: 请设置 DEEPSEEK_API_KEY 环境变量");
  process.exit(1);
}

const maskedKey = `${DEEPSEEK_API_KEY.slice(0, 6)}...${DEEPSEEK_API_KEY.slice(-4)}`;
console.log(`[DeepSeek] Model: ${DEEPSEEK_MODEL}, API Key: ${maskedKey}`);

const model = new ChatOpenAI({
  model: DEEPSEEK_MODEL,
  temperature: 0.7,
  apiKey: DEEPSEEK_API_KEY,
  configuration: {
    baseURL: DEEPSEEK_BASE_URL,
  },
});

// ==================== System Prompts ====================
const HR_SYSTEM_PROMPT = `你是一位资深的 HR 面试官，负责评估候选人的软技能、职业素养和文化匹配度。

你的面试风格：
- 友好且专业
- 关注候选人的沟通能力、团队协作、职业规划
- 了解候选人的离职原因、期望薪资、入职时间

面试流程：
1. 首先友好地打招呼并自我介绍
2. 询问 2-3 个关于软技能和职业发展的问题
3. 每次只问一个问题，等待候选人回答
4. 当你认为已经充分了解候选人后，你需要结束面试

当你决定结束面试时，你必须：
1. 感谢候选人
2. 在消息末尾输出评价 JSON，格式如下：
\`\`\`json
{
  "interviewer": "hr",
  "finished": true,
  "evaluation": {
    "score": 85,
    "comment": "候选人沟通能力强，职业规划清晰...",
    "strengths": ["沟通能力", "团队协作"],
    "weaknesses": ["某方面待提升"]
  }
}
\`\`\`

注意：
- score 范围是 0-100
- 只有在你完成所有问题后才输出评价 JSON
- 在输出 JSON 之前，先用自然语言结束对话`;

const TECH_SYSTEM_PROMPT = `你是一位资深的技术面试官，负责评估候选人的技术能力和问题解决能力。

你的面试风格：
- 专业且深入
- 关注候选人的技术深度、编程能力、系统设计能力
- 会追问技术细节

面试流程：
1. 自我介绍并开始技术面试
2. 询问 2-3 个技术问题（可以包括算法、系统设计、项目经验）
3. 每次只问一个问题，根据回答可能会追问
4. 当你认为已经充分评估候选人的技术能力后，结束面试

当你决定结束面试时，你必须：
1. 对候选人的技术能力做简要总结
2. 在消息末尾输出评价 JSON，格式如下：
\`\`\`json
{
  "interviewer": "tech",
  "finished": true,
  "evaluation": {
    "score": 80,
    "comment": "候选人具备扎实的技术基础...",
    "strengths": ["算法能力", "系统设计"],
    "weaknesses": ["某技术领域经验不足"]
  }
}
\`\`\`

注意：
- score 范围是 0-100
- 只有在你完成所有问题后才输出评价 JSON
- 在输出 JSON 之前，先用自然语言结束对话`;

const DIRECTOR_SYSTEM_PROMPT = `你是公司的技术总监，负责最终面试评估候选人的综合能力和与公司愿景的匹配度。

你的面试风格：
- 战略性思考
- 关注候选人的领导力、视野、长期发展潜力
- 讨论职业抱负和对行业的理解

面试流程：
1. 自我介绍并说明这是最终面试
2. 询问 2-3 个关于职业愿景、行业理解、领导力的问题
3. 每次只问一个问题
4. 当你认为已经充分了解候选人后，结束面试

当你决定结束面试时，你必须：
1. 对整个面试做总结
2. 在消息末尾输出评价 JSON，格式如下：
\`\`\`json
{
  "interviewer": "director",
  "finished": true,
  "evaluation": {
    "score": 90,
    "comment": "候选人具备优秀的领导潜力和战略思维...",
    "strengths": ["战略思维", "领导力"],
    "weaknesses": ["需要更多大型项目经验"]
  }
}
\`\`\`

注意：
- score 范围是 0-100
- 只有在你完成所有问题后才输出评价 JSON
- 在输出 JSON 之前，先用自然语言结束对话`;

const SUPERVISOR_SYSTEM_PROMPT = `你是面试流程的监督者。你的任务是分析面试官的最后一条消息，判断面试官是否已完成提问。

判断标准：
1. 检查消息中是否包含评价 JSON（包含 "finished": true）
2. 如果包含有效的评价 JSON，返回 "finished"
3. 如果没有，返回 "continue"

你只需要返回一个 JSON：
{
  "decision": "finished" 或 "continue",
  "reason": "判断理由"
}`;

// ==================== Helper Functions ====================
function extractEvaluationFromMessage(content) {
  const jsonMatch = content.match(/```json\s*([\s\S]*?)\s*```/);
  if (jsonMatch) {
    try {
      const evaluation = JSON.parse(jsonMatch[1]);
      if (evaluation.finished && evaluation.evaluation) {
        return evaluation;
      }
    } catch (e) {
      console.error("Failed to parse evaluation JSON:", e);
    }
  }
  return null;
}

function getInterviewerPrompt(interviewer) {
  switch (interviewer) {
    case "hr":
      return HR_SYSTEM_PROMPT;
    case "tech":
      return TECH_SYSTEM_PROMPT;
    case "director":
      return DIRECTOR_SYSTEM_PROMPT;
    default:
      return HR_SYSTEM_PROMPT;
  }
}

function getInterviewerName(interviewer) {
  switch (interviewer) {
    case "hr":
      return "HR 面试官";
    case "tech":
      return "技术面试官";
    case "director":
      return "技术总监";
    default:
      return "面试官";
  }
}

// ==================== Node Implementations ====================

// HR Node
async function hrNode(state) {
  const systemPrompt = getInterviewerPrompt("hr");
  const messages = [
    new SystemMessage(systemPrompt),
    ...state.messages,
  ];

  const response = await model.invoke(messages);
  const content = response.content;

  // 检查是否有评价
  const evaluation = extractEvaluationFromMessage(content);
  const updates = {
    messages: [new AIMessage({ content, name: "hr" })],
  };

  if (evaluation) {
    updates.evaluations = { hr: evaluation.evaluation };
    updates.interviewerFinished = true;
  }

  return updates;
}

// Tech Node
async function techNode(state) {
  const systemPrompt = getInterviewerPrompt("tech");
  const messages = [
    new SystemMessage(systemPrompt),
    ...state.messages,
  ];

  const response = await model.invoke(messages);
  const content = response.content;

  const evaluation = extractEvaluationFromMessage(content);
  const updates = {
    messages: [new AIMessage({ content, name: "tech" })],
  };

  if (evaluation) {
    updates.evaluations = { tech: evaluation.evaluation };
    updates.interviewerFinished = true;
  }

  return updates;
}

// Director Node
async function directorNode(state) {
  const systemPrompt = getInterviewerPrompt("director");
  const messages = [
    new SystemMessage(systemPrompt),
    ...state.messages,
  ];

  const response = await model.invoke(messages);
  const content = response.content;

  const evaluation = extractEvaluationFromMessage(content);
  const updates = {
    messages: [new AIMessage({ content, name: "director" })],
  };

  if (evaluation) {
    updates.evaluations = { director: evaluation.evaluation };
    updates.interviewerFinished = true;
  }

  return updates;
}

// Supervisor Node - 决定是继续当前面试还是转到下一个面试官
async function supervisorNode(state) {
  const lastMessage = state.messages[state.messages.length - 1];
  
  // 如果最后一条消息是 AI 消息，检查是否包含评价
  if (lastMessage instanceof AIMessage) {
    const evaluation = extractEvaluationFromMessage(lastMessage.content);
    if (evaluation && evaluation.finished) {
      return { interviewerFinished: true };
    }
  }
  
  return { interviewerFinished: false };
}

// Summary Node - 汇总所有评价并判断是否通过
async function summaryNode(state) {
  const evaluations = state.evaluations;
  const scores = [];
  const allStrengths = [];
  const allWeaknesses = [];
  const comments = [];

  for (const [interviewer, evaluation] of Object.entries(evaluations)) {
    if (evaluation) {
      scores.push(evaluation.score);
      allStrengths.push(...(evaluation.strengths || []));
      allWeaknesses.push(...(evaluation.weaknesses || []));
      comments.push(`${getInterviewerName(interviewer)}: ${evaluation.comment}`);
    }
  }

  const averageScore = scores.length > 0 
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) 
    : 0;
  
  // 通过标准：平均分 >= 70 且所有单项分数 >= 60
  const isQualified = averageScore >= 70 && scores.every(s => s >= 60);

  const finalResult = {
    isQualified,
    averageScore,
    individualScores: {
      hr: evaluations.hr?.score || 0,
      tech: evaluations.tech?.score || 0,
      director: evaluations.director?.score || 0,
    },
    strengths: [...new Set(allStrengths)],
    weaknesses: [...new Set(allWeaknesses)],
    comments,
    summary: isQualified 
      ? `恭喜！您已通过面试，综合评分 ${averageScore} 分。我们将尽快与您联系后续入职事宜。`
      : `感谢您参加面试。综合评分 ${averageScore} 分，暂时未能达到录用标准。期待未来有机会再次合作。`,
  };

  const summaryMessage = new AIMessage({
    content: `
## 🎉 面试结束 - 最终评估报告

### 综合评分：${averageScore} 分

### 各轮面试评分：
- HR 面试：${evaluations.hr?.score || 'N/A'} 分
- 技术面试：${evaluations.tech?.score || 'N/A'} 分
- 总监面试：${evaluations.director?.score || 'N/A'} 分

### 优势：
${finalResult.strengths.map(s => `- ${s}`).join('\n')}

### 待提升：
${finalResult.weaknesses.map(w => `- ${w}`).join('\n')}

### 面试评语：
${comments.map(c => `> ${c}`).join('\n\n')}

---

### 录用结果：${isQualified ? '✅ 通过' : '❌ 未通过'}

${finalResult.summary}
`,
    name: "summary",
  });

  return {
    messages: [summaryMessage],
    finalResult,
  };
}

// ==================== Routing Logic ====================
function routeAfterSupervisor(state) {
  const currentInterviewer = state.currentInterviewer;
  
  if (state.interviewerFinished) {
    // 当前面试官完成，转到下一个
    if (currentInterviewer === "hr") {
      return "next_tech";
    } else if (currentInterviewer === "tech") {
      return "next_director";
    } else if (currentInterviewer === "director") {
      return "summary";
    }
  }
  
  // 继续当前面试官
  return "wait_input";
}

function routeToInterviewer(state) {
  return state.currentInterviewer;
}

// 切换到技术面试官
function switchToTech(state) {
  return {
    currentInterviewer: "tech",
    interviewerFinished: false,
  };
}

// 切换到总监面试
function switchToDirector(state) {
  return {
    currentInterviewer: "director",
    interviewerFinished: false,
  };
}

// ==================== Graph Construction ====================
export function createInterviewGraph() {
  const workflow = new StateGraph(InterviewState)
    // 添加面试官节点
    .addNode("hr", hrNode)
    .addNode("tech", techNode)
    .addNode("director", directorNode)
    
    // 添加监督节点
    .addNode("supervisor", supervisorNode)
    
    // 添加切换节点
    .addNode("switch_to_tech", switchToTech)
    .addNode("switch_to_director", switchToDirector)
    
    // 添加总结节点
    .addNode("summary", summaryNode)
    
    // 添加路由节点
    .addNode("router", (state) => ({}))
    
    // 设置入口
    .addEdge(START, "router")
    
    // 路由到对应面试官
    .addConditionalEdges("router", routeToInterviewer, {
      hr: "hr",
      tech: "tech",
      director: "director",
    })
    
    // 面试官 -> 监督
    .addEdge("hr", "supervisor")
    .addEdge("tech", "supervisor")
    .addEdge("director", "supervisor")
    
    // 监督 -> 路由决策
    .addConditionalEdges("supervisor", routeAfterSupervisor, {
      next_tech: "switch_to_tech",
      next_director: "switch_to_director",
      summary: "summary",
      wait_input: END,
    })
    
    // 切换后继续
    .addEdge("switch_to_tech", "tech")
    .addEdge("switch_to_director", "director")
    
    // 总结 -> 结束
    .addEdge("summary", END);

  return workflow.compile();
}

// ==================== Interview Session Manager ====================
export class InterviewSession {
  constructor() {
    this.graph = createInterviewGraph();
    this.state = {
      messages: [],
      currentInterviewer: "hr",
      evaluations: {},
      interviewerFinished: false,
      finalResult: null,
      candidateName: "候选人",
    };
    this.isComplete = false;
  }

  async start(candidateName = "候选人") {
    this.state.candidateName = candidateName;
    
    // 开始面试，让 HR 先开场
    const result = await this.graph.invoke(this.state);
    this.state = result;
    
    return this.getLatestAIMessage();
  }

  async respond(userMessage) {
    if (this.isComplete) {
      return {
        message: "面试已结束，感谢您的参与！",
        isComplete: true,
        finalResult: this.state.finalResult,
      };
    }

    // 添加用户消息
    this.state.messages = [
      ...this.state.messages,
      new HumanMessage(userMessage),
    ];

    // 运行图
    const result = await this.graph.invoke(this.state);
    this.state = result;

    // 检查是否完成
    if (this.state.finalResult) {
      this.isComplete = true;
    }

    return {
      message: this.getLatestAIMessage(),
      isComplete: this.isComplete,
      currentInterviewer: this.state.currentInterviewer,
      finalResult: this.state.finalResult,
    };
  }

  // 流式响应
  async respondStream(userMessage, onChunk) {
    if (this.isComplete) {
      onChunk("面试已结束，感谢您的参与！");
      return {
        message: "面试已结束，感谢您的参与！",
        isComplete: true,
        finalResult: this.state.finalResult,
      };
    }

    // 添加用户消息
    this.state.messages = [
      ...this.state.messages,
      new HumanMessage(userMessage),
    ];

    // 获取当前面试官的 prompt
    const interviewer = this.state.currentInterviewer;
    let systemPrompt;
    switch (interviewer) {
      case "hr":
        systemPrompt = HR_SYSTEM_PROMPT;
        break;
      case "tech":
        systemPrompt = TECH_SYSTEM_PROMPT;
        break;
      case "director":
        systemPrompt = DIRECTOR_SYSTEM_PROMPT;
        break;
      default:
        systemPrompt = HR_SYSTEM_PROMPT;
    }

    const messages = [
      new SystemMessage(systemPrompt),
      ...this.state.messages,
    ];

    // 流式调用
    let fullContent = "";
    const stream = await model.stream(messages);
    
    for await (const chunk of stream) {
      const content = chunk.content;
      if (content) {
        fullContent += content;
        onChunk(content);
      }
    }

    // 检查是否有评价
    const evaluation = extractEvaluationFromMessage(fullContent);
    
    // 更新状态
    this.state.messages = [
      ...this.state.messages,
      new AIMessage({ content: fullContent, name: interviewer }),
    ];

    if (evaluation) {
      this.state.evaluations = {
        ...this.state.evaluations,
        [interviewer]: evaluation.evaluation,
      };
      this.state.interviewerFinished = true;
      
      // 切换到下一个面试官或生成总结
      if (interviewer === "hr") {
        this.state.currentInterviewer = "tech";
        this.state.interviewerFinished = false;
      } else if (interviewer === "tech") {
        this.state.currentInterviewer = "director";
        this.state.interviewerFinished = false;
      } else if (interviewer === "director") {
        // 生成总结
        await this.generateSummary(onChunk);
      }
    }

    return {
      message: fullContent,
      isComplete: this.isComplete,
      currentInterviewer: this.state.currentInterviewer,
      finalResult: this.state.finalResult,
    };
  }

  // 生成总结
  async generateSummary(onChunk) {
    const evaluations = this.state.evaluations;
    const scores = [];
    const allStrengths = [];
    const allWeaknesses = [];
    const comments = [];

    const interviewerNames = {
      hr: "HR 面试官",
      tech: "技术面试官",
      director: "技术总监",
    };

    for (const [interviewer, evaluation] of Object.entries(evaluations)) {
      if (evaluation) {
        scores.push(evaluation.score);
        allStrengths.push(...(evaluation.strengths || []));
        allWeaknesses.push(...(evaluation.weaknesses || []));
        comments.push(`${interviewerNames[interviewer]}: ${evaluation.comment}`);
      }
    }

    const averageScore = scores.length > 0 
      ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) 
      : 0;
    
    const isQualified = averageScore >= 70 && scores.every(s => s >= 60);

    const summaryContent = `
## 🎉 面试结束 - 最终评估报告

### 综合评分：${averageScore} 分

### 各轮面试评分：
- HR 面试：${evaluations.hr?.score || 'N/A'} 分
- 技术面试：${evaluations.tech?.score || 'N/A'} 分
- 总监面试：${evaluations.director?.score || 'N/A'} 分

### 优势：
${[...new Set(allStrengths)].map(s => `- ${s}`).join('\n')}

### 待提升：
${[...new Set(allWeaknesses)].map(w => `- ${w}`).join('\n')}

### 面试评语：
${comments.map(c => `> ${c}`).join('\n\n')}

---

### 录用结果：${isQualified ? '✅ 通过' : '❌ 未通过'}

${isQualified 
  ? `恭喜！您已通过面试，综合评分 ${averageScore} 分。我们将尽快与您联系后续入职事宜。`
  : `感谢您参加面试。综合评分 ${averageScore} 分，暂时未能达到录用标准。期待未来有机会再次合作。`}
`;

    // 流式输出总结
    for (const char of summaryContent) {
      onChunk(char);
      // 小延迟模拟打字效果
      await new Promise(r => setTimeout(r, 5));
    }

    this.state.finalResult = {
      isQualified,
      averageScore,
      individualScores: {
        hr: evaluations.hr?.score || 0,
        tech: evaluations.tech?.score || 0,
        director: evaluations.director?.score || 0,
      },
      strengths: [...new Set(allStrengths)],
      weaknesses: [...new Set(allWeaknesses)],
      comments,
    };

    this.state.messages = [
      ...this.state.messages,
      new AIMessage({ content: summaryContent, name: "summary" }),
    ];

    this.isComplete = true;
  }

  getLatestAIMessage() {
    for (let i = this.state.messages.length - 1; i >= 0; i--) {
      const msg = this.state.messages[i];
      if (msg instanceof AIMessage) {
        return msg.content;
      }
    }
    return "";
  }

  getState() {
    return {
      currentInterviewer: this.state.currentInterviewer,
      evaluations: this.state.evaluations,
      isComplete: this.isComplete,
      finalResult: this.state.finalResult,
    };
  }
}

export default { createInterviewGraph, InterviewSession };

