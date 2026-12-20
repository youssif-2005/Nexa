"""Data Analyst: safe parsing of uploaded xlsx/csv/docx, column detection, stats computed in code."""


class DataFileError(Exception):
    """A data file we will not analyze. `reason` is shown to the owner (translated in the frontend)."""

    REASONS = ("corrupted", "empty", "macros", "too_big", "too_many_rows", "too_many_columns", "too_many_sheets",
               "timeout", "unsupported")  # fmt: skip

    def __init__(self, reason: str, detail: str = ""):
        assert reason in self.REASONS, reason
        super().__init__(f"{reason}: {detail}" if detail else reason)
        self.reason = reason
