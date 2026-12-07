from datetime import date

# Hand-written, non-AI prompts. Gentle and optional — no streaks or guilt.
JOURNAL_PROMPTS = [
    "What made you smile today, even briefly?",
    "Who are you grateful for this week, and why?",
    "Describe a small moment you'd like to remember.",
    "What's something you learned about yourself recently?",
    "Write a few lines to someone you miss.",
    "What does a good day look like for you right now?",
    "What are you looking forward to?",
    "Which conversation stayed with you this week?",
    "What would you like to let go of?",
    "Name three things that felt kind today.",
]


def prompt_for(day: date) -> str:
    return JOURNAL_PROMPTS[day.toordinal() % len(JOURNAL_PROMPTS)]
