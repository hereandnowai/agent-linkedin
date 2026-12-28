"""
tools/langchain_tools.py
────────────────────────
Custom LangChain tools that the agent can invoke:
  • ContentWriterTool  – generates LinkedIn post copy via Gemma
  • LinkedInPostTool   – publishes post + optional image
"""

import asyncio
from typing import Optional, Type

from langchain_core.tools import BaseTool
from langchain_ollama import ChatOllama
from langchain_core.messages import HumanMessage, SystemMessage
from pydantic import BaseModel, Field
from rich.console import Console

from tools.linkedin_publisher import LinkedInPublisher

console = Console()


# ── Input schemas ──────────────────────────────────────────────────────────────

class ContentWriterInput(BaseModel):
    topic: str = Field(description="The topic or idea for the LinkedIn post.")
    tone: str  = Field(
        default="professional yet conversational",
        description="Desired tone: professional, casual, inspirational, educational, etc.",
    )
    include_hashtags: bool = Field(
        default=True,
        description="Whether to include relevant hashtags at the end.",
    )
    word_count: int = Field(
        default=200,
        description="Approximate desired word count for the post.",
    )


class LinkedInPostInput(BaseModel):
    content: str = Field(description="The final post text to publish on LinkedIn.")
    image_path: Optional[str] = Field(
        default=None,
        description="Absolute file path to an image to attach (jpg/png). Leave empty for text-only.",
    )


# ── Tool 1: Content Writer ─────────────────────────────────────────────────────

class ContentWriterTool(BaseTool):
    """
    Writes high-quality LinkedIn posts using the local Gemma model via Ollama.
    """

    name: str        = "content_writer"
    description: str = (
        "Generate a polished LinkedIn post on any given topic. "
        "Provide the topic, desired tone, whether to include hashtags, "
        "and approximate word count."
    )
    args_schema: Type[BaseModel] = ContentWriterInput

    # Injected via constructor
    llm: ChatOllama = Field(exclude=True)

    class Config:
        arbitrary_types_allowed = True

    def _run(
        self,
        topic: str,
        tone: str = "professional yet conversational",
        include_hashtags: bool = True,
        word_count: int = 200,
    ) -> str:
        system_prompt = (
            "You are an expert LinkedIn content strategist. "
            "You write authentic, engaging posts that drive real conversations. "
            "You understand LinkedIn's algorithm and write posts that get traction. "
            "Never use corporate jargon. Be human, specific, and valuable."
        )

        hashtag_instruction = (
            "End the post with 3–5 highly relevant hashtags." if include_hashtags
            else "Do NOT include any hashtags."
        )

        user_prompt = f"""Write a LinkedIn post about: "{topic}"

Requirements:
- Tone: {tone}
- Word count: approximately {word_count} words
- {hashtag_instruction}
- Start with a strong hook (first line must stop the scroll)
- Use short paragraphs (1–3 sentences max) for readability
- Include one concrete insight, story, or actionable takeaway
- End with a question to encourage comments

Return ONLY the post text. No explanations, no meta-commentary."""

        messages = [
            SystemMessage(content=system_prompt),
            HumanMessage(content=user_prompt),
        ]

        console.print(f"[cyan]🤖 Generating content with Gemma on topic: '{topic}'...[/cyan]")
        response = self.llm.invoke(messages)
        content  = response.content.strip()
        console.print("[green]✅ Content generated![/green]")
        return content

    async def _arun(self, *args, **kwargs) -> str:
        return self._run(*args, **kwargs)


# ── Tool 2: LinkedIn Publisher ─────────────────────────────────────────────────

class LinkedInPostTool(BaseTool):
    """
    Publishes a post on LinkedIn, optionally with an image.
    """

    name: str        = "linkedin_publisher"
    description: str = (
        "Publish a post on LinkedIn. "
        "Provide the post text and, optionally, an absolute file path to an image."
    )
    args_schema: Type[BaseModel] = LinkedInPostInput

    # Injected via constructor
    email: str    = Field(exclude=True)
    password: str = Field(exclude=True)
    headless: bool = Field(default=False, exclude=True)

    class Config:
        arbitrary_types_allowed = True

    def _run(self, content: str, image_path: Optional[str] = None) -> str:
        """Runs the async publisher synchronously."""
        return asyncio.run(self._publish(content, image_path))

    async def _arun(self, content: str, image_path: Optional[str] = None) -> str:
        return await self._publish(content, image_path)

    async def _publish(self, content: str, image_path: Optional[str] = None) -> str:
        async with LinkedInPublisher(
            email    = self.email,
            password = self.password,
            headless = self.headless,
        ) as publisher:
            logged_in = await publisher.login()
            if not logged_in:
                return "❌ LinkedIn login failed. Check your credentials."

            success = await publisher.publish_post(content, image_path)
            if success:
                return "✅ Post published successfully on LinkedIn!"
            return "❌ Failed to publish post. Please check the browser window."
