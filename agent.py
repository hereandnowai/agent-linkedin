"""
agent.py
────────
The LinkedIn AI Agent — orchestrates content writing + publishing
using a LangChain ReAct agent backed by Gemma 4:31b via Ollama.
"""

import os
from typing import Optional

from langchain_ollama import ChatOllama
from langchain.agents import AgentExecutor, create_react_agent
from langchain_core.prompts import PromptTemplate
from langchain_core.tools import BaseTool
from rich.console import Console
from rich.panel import Panel

from tools.langchain_tools import ContentWriterTool, LinkedInPostTool

console = Console()

# ── System / ReAct prompt ──────────────────────────────────────────────────────

AGENT_PROMPT = PromptTemplate.from_template("""
You are a LinkedIn AI Agent. Your job is to help users create and publish
compelling LinkedIn posts, optionally with images.

You have access to the following tools:
{tools}

Tool names available: {tool_names}

Follow this exact format for EVERY response:

Thought: Think about what to do next
Action: the tool name to use (must be one of: {tool_names})
Action Input: the input to the tool (valid JSON)
Observation: the result of the tool call
... (repeat Thought/Action/Action Input/Observation as needed)
Thought: I now have the final answer
Final Answer: A clear summary of what was accomplished

Guidelines:
- Always WRITE content first using content_writer, then PUBLISH with linkedin_publisher.
- Never publish without reviewing the content first (include it in Final Answer).
- If the user provides an image path, always pass it to linkedin_publisher.
- If no image is provided, publish as text-only.

Begin!

Human request: {input}

{agent_scratchpad}
""")


# ── Agent Builder ──────────────────────────────────────────────────────────────

class LinkedInAgent:
    """
    Wraps a LangChain ReAct agent with LinkedIn-specific tools.
    """

    def __init__(
        self,
        ollama_base_url: str = "http://localhost:11434",
        model: str = "gemma4:31b",
        temperature: float = 0.8,
        linkedin_email: str = "",
        linkedin_password: str = "",
        headless: bool = False,
        max_iterations: int = 6,
    ):
        # ── LLM ───────────────────────────────────────────────────
        console.print(
            Panel(
                f"[bold cyan]Model:[/bold cyan] {model}\n"
                f"[bold cyan]Ollama:[/bold cyan] {ollama_base_url}",
                title="🤖 LinkedIn AI Agent",
                border_style="cyan",
            )
        )

        self.llm = ChatOllama(
            model       = model,
            base_url    = ollama_base_url,
            temperature = temperature,
        )

        # ── Tools ──────────────────────────────────────────────────
        self.tools: list[BaseTool] = [
            ContentWriterTool(llm=self.llm),
            LinkedInPostTool(
                email    = linkedin_email,
                password = linkedin_password,
                headless = headless,
            ),
        ]

        # ── Agent ──────────────────────────────────────────────────
        react_agent = create_react_agent(
            llm     = self.llm,
            tools   = self.tools,
            prompt  = AGENT_PROMPT,
        )

        self.executor = AgentExecutor(
            agent          = react_agent,
            tools          = self.tools,
            verbose        = True,
            max_iterations = max_iterations,
            handle_parsing_errors=True,
        )

    # ── Public interface ───────────────────────────────────────────────────────

    def run(self, user_request: str) -> str:
        """Execute the agent with a natural-language instruction."""
        console.print(f"\n[bold yellow]📨 Request:[/bold yellow] {user_request}\n")
        result = self.executor.invoke({"input": user_request})
        output = result.get("output", "No output.")
        console.print(
            Panel(output, title="✅ Agent Result", border_style="green")
        )
        return output
