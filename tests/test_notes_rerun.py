"""A run records its own notes even when an earlier run in the same process raised the
same one (the interface runs commands in-process; ERR-2)."""

from fluorostats import notes


def _run() -> list[dict[str, str]]:
    with notes.recording():
        notes.note("the same fallback", "channel_position", stacklevel=1)
        return notes.recorded()


def test_a_second_run_in_the_same_process_records_the_note_again():
    assert _run() == [{"code": "channel_position", "text": "the same fallback"}]
    assert _run() == [{"code": "channel_position", "text": "the same fallback"}]
