// 必须在最开始加载 .env，在其他模块导入之前
import dotenv from "dotenv";
dotenv.config({ override: true });

import express from "express";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

// 延迟导入，确保环境变量已加载
const { InterviewSession } = await import("./interview-graph.js");

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

// 存储面试会话
const sessions = new Map();

// Middleware
app.use(express.json());
app.use(express.static(join(__dirname, "../public")));

// 创建新面试会话
app.post("/api/interview/start", async (req, res) => {
  try {
    const { candidateName } = req.body;
    const sessionId = Date.now().toString(36) + Math.random().toString(36).substr(2);
    
    const session = new InterviewSession();
    const greeting = await session.start(candidateName || "候选人");
    
    sessions.set(sessionId, session);
    
    res.json({
      success: true,
      sessionId,
      message: greeting,
      currentInterviewer: session.getState().currentInterviewer,
    });
  } catch (error) {
    console.error("Error starting interview:", error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 发送面试回复
app.post("/api/interview/respond", async (req, res) => {
  try {
    const { sessionId, message } = req.body;
    
    if (!sessionId || !sessions.has(sessionId)) {
      return res.status(404).json({
        success: false,
        error: "Session not found",
      });
    }
    
    const session = sessions.get(sessionId);
    const response = await session.respond(message);
    
    // 如果面试结束，清理会话（可选，也可以保留用于查看结果）
    if (response.isComplete) {
      // sessions.delete(sessionId);
    }
    
    res.json({
      success: true,
      ...response,
    });
  } catch (error) {
    console.error("Error processing response:", error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 流式响应面试
app.post("/api/interview/stream", async (req, res) => {
  try {
    const { sessionId, message } = req.body;
    
    if (!sessionId || !sessions.has(sessionId)) {
      return res.status(404).json({
        success: false,
        error: "Session not found",
      });
    }
    
    const session = sessions.get(sessionId);
    
    // 设置 SSE 头
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();
    
    try {
      // 使用流式响应
      const result = await session.respondStream(message, (chunk) => {
        res.write(`data: ${JSON.stringify({ type: 'content', content: chunk })}\n\n`);
      });
      
      // 发送完成消息
      res.write(`data: ${JSON.stringify({
        type: 'complete',
        isComplete: result.isComplete,
        currentInterviewer: result.currentInterviewer,
        finalResult: result.finalResult,
      })}\n\n`);
      
    } catch (streamError) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: streamError.message })}\n\n`);
    }
    
    res.write('data: [DONE]\n\n');
    res.end();
    
  } catch (error) {
    console.error("Error in stream:", error);
    res.status(500).json({
      success: false,
      error: error.message,
    });
  }
});

// 获取会话状态
app.get("/api/interview/status/:sessionId", (req, res) => {
  const { sessionId } = req.params;
  
  if (!sessions.has(sessionId)) {
    return res.status(404).json({
      success: false,
      error: "Session not found",
    });
  }
  
  const session = sessions.get(sessionId);
  res.json({
    success: true,
    state: session.getState(),
  });
});

// 健康检查
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// 启动服务器
app.listen(PORT, () => {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  const modelName = process.env.MODEL_NAME || "deepseek-chat";
  
  console.log(`
╔══════════════════════════════════════════════════════════════╗
║                                                              ║
║   🎯 多智能体面试系统已启动 (DeepSeek)                         ║
║                                                              ║
║   访问地址: http://localhost:${PORT}                           ║
║                                                              ║
║   DeepSeek 配置:                                             ║
║   - Model: ${modelName.padEnd(46)}║
║   - API Key: ${apiKey ? '✅ 已设置' : '❌ 未设置 (请设置 DEEPSEEK_API_KEY)'}                ║
║                                                              ║
╚══════════════════════════════════════════════════════════════╝
  `);
});

export default app;

