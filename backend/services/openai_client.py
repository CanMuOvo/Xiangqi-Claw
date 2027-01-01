"""Centralized OpenAI client configuration."""

from __future__ import annotations

import os
from typing import Optional

from openai import APIStatusError, AsyncOpenAI

_client: Optional[AsyncOpenAI] = None

LLM_MODEL = os.environ.get("LLM_MODEL", "deepseek-chat")
BASE_URL = os.environ.get("LLM_BASE_URL", "https://api.deepseek.com")


def get_openai_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        _client = AsyncOpenAI(
            api_key=os.environ.get("OPENAI_API_KEY", ""),
            base_url=BASE_URL,
        )
    return _client


def llm_failure_detail(exc: APIStatusError) -> str:
    """LLM 服务错误 → 用户可读 detail；余额不足单独提示充值。"""
    msg = ""
    try:
        body = exc.body if isinstance(exc.body, dict) else {}
        msg = body.get("error", {}).get("message", "")
    except Exception:
        msg = ""
    if "Insufficient Balance" in msg:
        return "DeepSeek 账户余额不足，请前往 platform.deepseek.com 充值后重试"
    return f"AI 服务调用失败：{msg or exc.status_code}"
