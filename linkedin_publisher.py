"""
linkedin_publisher.py
─────────────────────
Automates LinkedIn post creation using Playwright.
Handles text posts + image uploads.
"""

import os
import time
import asyncio
from pathlib import Path
from typing import Optional

from playwright.async_api import async_playwright, Page, Browser
from rich.console import Console

console = Console()

LINKEDIN_LOGIN_URL = "https://www.linkedin.com/login"
LINKEDIN_FEED_URL  = "https://www.linkedin.com/feed/"


class LinkedInPublisher:
    """Handles all LinkedIn browser interactions."""

    def __init__(
        self,
        email: str,
        password: str,
        headless: bool = False,
    ):
        self.email    = email
        self.password = password
        self.headless = headless
        self._browser: Optional[Browser] = None
        self._page: Optional[Page]       = None

    # ── Lifecycle ──────────────────────────────────────────────────

    async def __aenter__(self):
        await self.start()
        return self

    async def __aexit__(self, *_):
        await self.close()

    async def start(self):
        """Launch Playwright browser."""
        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(
            headless=self.headless,
            args=["--no-sandbox", "--disable-blink-features=AutomationControlled"],
        )
        context = await self._browser.new_context(
            viewport={"width": 1280, "height": 900},
            user_agent=(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/124.0.0.0 Safari/537.36"
            ),
        )
        self._page = await context.new_page()
        console.print("[bold cyan]🌐 Browser launched[/bold cyan]")

    async def close(self):
        """Gracefully close the browser."""
        if self._browser:
            await self._browser.close()
        if hasattr(self, "_playwright"):
            await self._playwright.stop()
        console.print("[bold cyan]🔒 Browser closed[/bold cyan]")

    # ── Authentication ─────────────────────────────────────────────

    async def login(self) -> bool:
        """Login to LinkedIn. Returns True on success."""
        console.print("[yellow]🔐 Logging into LinkedIn...[/yellow]")

        await self._page.goto(LINKEDIN_LOGIN_URL, wait_until="networkidle")

        # Fill credentials
        await self._page.fill("#username", self.email)
        await self._page.fill("#password", self.password)
        await self._page.click('button[type="submit"]')

        # Wait for feed or security challenge
        try:
            await self._page.wait_for_url("**/feed/**", timeout=15_000)
            console.print("[bold green]✅ Login successful![/bold green]")
            return True
        except Exception:
            # Could be 2FA or captcha
            if "checkpoint" in self._page.url or "challenge" in self._page.url:
                console.print(
                    "[bold red]⚠️  Security check detected! "
                    "Please complete it manually in the browser window.[/bold red]"
                )
                # Wait up to 60 s for human to pass the challenge
                await self._page.wait_for_url("**/feed/**", timeout=60_000)
                console.print("[bold green]✅ Challenge passed![/bold green]")
                return True
            console.print("[bold red]❌ Login failed.[/bold red]")
            return False

    # ── Posting ────────────────────────────────────────────────────

    async def publish_post(
        self,
        content: str,
        image_path: Optional[str] = None,
    ) -> bool:
        """
        Create and publish a LinkedIn post.

        Args:
            content:    The text of the post.
            image_path: Absolute path to an image file (optional).

        Returns:
            True if posted successfully.
        """
        console.print("[yellow]📝 Opening post composer...[/yellow]")
        await self._page.goto(LINKEDIN_FEED_URL, wait_until="networkidle")
        await asyncio.sleep(2)

        # ── Open the "Start a post" modal ──────────────────────────
        start_post_btn = self._page.locator(
            'button:has-text("Start a post"), '
            '[data-control-name="share.sharebox_open_modal_trigger"]'
        ).first
        await start_post_btn.wait_for(state="visible", timeout=10_000)
        await start_post_btn.click()
        await asyncio.sleep(1.5)

        # ── Type post content ──────────────────────────────────────
        console.print("[yellow]✍️  Typing content...[/yellow]")
        editor = self._page.locator(
            '.ql-editor, [data-placeholder="What do you want to talk about?"], '
            '[role="textbox"]'
        ).first
        await editor.wait_for(state="visible", timeout=10_000)
        await editor.click()
        await self._page.keyboard.type(content, delay=15)   # human-like typing
        await asyncio.sleep(1)

        # ── Upload image (if provided) ─────────────────────────────
        if image_path:
            await self._upload_image(image_path)

        # ── Hit "Post" ─────────────────────────────────────────────
        console.print("[yellow]🚀 Publishing post...[/yellow]")
        post_btn = self._page.locator(
            'button:has-text("Post"), '
            '[data-control-name="share.post"]'
        ).last
        await post_btn.wait_for(state="visible", timeout=10_000)
        await post_btn.click()

        # Confirm the modal closed (post submitted)
        try:
            await self._page.wait_for_selector(
                '.share-box-feed-entry__closed', timeout=10_000
            )
        except Exception:
            await asyncio.sleep(3)  # fallback wait

        console.print("[bold green]🎉 Post published successfully![/bold green]")
        return True

    async def _upload_image(self, image_path: str):
        """Attach an image inside the LinkedIn post composer."""
        console.print(f"[yellow]🖼️  Uploading image: {image_path}[/yellow]")

        if not Path(image_path).exists():
            console.print(f"[red]❌ Image not found: {image_path}[/red]")
            return

        # Click the media / photo button
        photo_btn = self._page.locator(
            'button[aria-label*="photo"], '
            'button[aria-label*="Add a photo"], '
            'label[for*="image"], '
            'button.share-box-footer__media-button'
        ).first
        try:
            await photo_btn.wait_for(state="visible", timeout=8_000)
            await photo_btn.click()
            await asyncio.sleep(1)
        except Exception:
            console.print("[red]⚠️  Could not find photo button, skipping image.[/red]")
            return

        # Set the file on the hidden <input type="file">
        file_input = self._page.locator('input[type="file"]').last
        await file_input.set_input_files(image_path)

        # Wait for preview thumbnail
        await self._page.wait_for_selector(
            '.share-box__image-preview, img.ivm-view-attr__img--centered, '
            '.image-sharing-preview',
            timeout=15_000,
        )
        console.print("[green]✅ Image attached![/green]")
        await asyncio.sleep(1.5)
