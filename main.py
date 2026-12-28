"""
main.py
───────
CLI entry point for the LinkedIn AI Agent.

Usage examples:
  # Text-only post
  python main.py run --topic "Why Python is still the king of AI in 2025"

  # Post with image
  python main.py run --topic "My journey building AI agents" --image /path/to/banner.png

  # Full natural-language instruction
  python main.py ask "Write a post about the future of remote work and publish it with /home/user/pics/remote.jpg"
"""

import os
import typer
from dotenv import load_dotenv
from rich.console import Console
from rich.prompt import Prompt

from agent import LinkedInAgent

load_dotenv()
app     = Console()
cli     = typer.Typer(help="🤖 LinkedIn AI Agent — powered by Gemma 4:31b + LangChain")


def _build_agent() -> LinkedInAgent:
    return LinkedInAgent(
        ollama_base_url   = os.getenv("OLLAMA_BASE_URL", "http://localhost:11434"),
        model             = os.getenv("OLLAMA_MODEL", "gemma4:31b"),
        temperature       = float(os.getenv("TEMPERATURE", "0.8")),
        linkedin_email    = os.getenv("LINKEDIN_EMAIL", ""),
        linkedin_password = os.getenv("LINKEDIN_PASSWORD", ""),
        headless          = os.getenv("HEADLESS", "false").lower() == "true",
    )


@cli.command()
def run(
    topic: str = typer.Option(..., "--topic", "-t", help="Post topic / idea"),
    image: str = typer.Option(None,  "--image", "-i", help="Absolute path to image file"),
    tone:  str = typer.Option("professional yet conversational", "--tone", help="Writing tone"),
    words: int = typer.Option(200, "--words", "-w", help="Approx word count"),
    hashtags: bool = typer.Option(True, "--hashtags/--no-hashtags", help="Include hashtags"),
):
    """Write content and publish a LinkedIn post (structured options)."""
    agent = _build_agent()

    image_clause = f" Attach the image at: {image}." if image else ""
    instruction = (
        f"Write a LinkedIn post about '{topic}'. "
        f"Use a {tone} tone, approximately {words} words. "
        f"{'Include' if hashtags else 'Do NOT include'} hashtags. "
        f"Then publish it on LinkedIn.{image_clause}"
    )
    agent.run(instruction)


@cli.command()
def ask(
    instruction: str = typer.Argument(..., help="Natural language instruction for the agent"),
):
    """Give the agent a free-form natural language instruction."""
    agent = _build_agent()
    agent.run(instruction)


@cli.command()
def interactive():
    """Start an interactive session with the agent."""
    agent = _build_agent()
    app.print("[bold cyan]💬 Interactive LinkedIn Agent — type 'exit' to quit[/bold cyan]\n")

    while True:
        user_input = Prompt.ask("[bold green]You[/bold green]")
        if user_input.strip().lower() in ("exit", "quit", "q"):
            app.print("[yellow]👋 Goodbye![/yellow]")
            break
        agent.run(user_input)


if __name__ == "__main__":
    cli()
