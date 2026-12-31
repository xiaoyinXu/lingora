"""Exercise the installed OpenTUI runtime in a disposable interactive terminal."""
import fcntl
import os
import pty
import select
import sqlite3
import struct
import subprocess
import tempfile
import termios
import time


def run(home, scenario, expected_cards):
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 28, 116, 0, 0))
    env = dict(os.environ, HOME=home, TERM="xterm-256color", COLORTERM="truecolor")
    command = ["node", "bin/lingora.mjs", "test", "1", "--offline"]
    proc = subprocess.Popen(command, stdin=slave, stdout=slave, stderr=slave, env=env, start_new_session=True)

    def expect(marker):
        data = b""
        end = time.monotonic() + 5
        while time.monotonic() < end and marker not in data:
            if select.select([master], [], [], 0.1)[0]:
                data += os.read(master, 65536)
            elif proc.poll() is not None:
                break
        assert marker in data, (marker, data[-300:])

    try:
        expect(b"Reading lab")
        scenario(master, expect)
        expect(b"\x1b[?1049l")
        end = time.monotonic() + 5
        while proc.poll() is None and time.monotonic() < end:
            if select.select([master], [], [], 0.1)[0]:
                os.read(master, 65536)
        assert proc.poll() == 0
        with sqlite3.connect(os.path.join(home, ".lingora", "lingora.db")) as db:
            assert db.execute("SELECT kind FROM cards").fetchall() == expected_cards
    finally:
        if proc.poll() is None:
            os.killpg(proc.pid, 9)
            proc.wait()
        os.close(master)
        os.close(slave)


def exercise(master, expect):
    os.write(master, b"vis\r")
    expect(b"Sentence translation requires Codex")
    # Esc leaves Visual first, then returns to the quiz.
    os.write(master, b"\x1b")
    expect(b"NORMAL")
    os.write(master, b"\x1b")
    expect(b"Choose")
    for command, mode, key in [
        (b"ggVj", b"V-LINE", b"\x1b"),
        (b"ggVj", b"V-LINE", b"\x03"),
        (b"v2wo", b"VISUAL", b"\x03"),
    ]:
        os.write(master, command)
        expect(mode)
        os.write(master, key)
        expect(b"NORMAL")
        os.write(master, b"\x1b")
        expect(b"Choose")
    os.write(master, b"h")
    expect(b"Hint")
    # Click and drag across the first paragraph, then jump to the first answer.
    os.write(master, b"\x1b[<0;8;9M\x1b[<32;19;9M\x1b[<0;19;9m\r")
    expect(b"Sentence translation requires Codex")
    os.write(master, b"\x1b")
    expect(b"Choose")
    os.write(master, b"s\x1b[B\r")
    expect(b"ECDICT")
    os.write(master, b"f")
    expect(b"Saved to Vocabulary")
    os.write(master, b"s")
    expect(b"Translate")
    os.write(master, b"a\r")
    expect(b"Next")
    os.write(master, b"\r")
    expect(b"ROUND COMPLETE")
    os.write(master, b"q")


def interrupt_safety(master, expect):
    # The last option is in ECDICT. Repeated interrupts must keep focus on it.
    os.write(master, b"G")
    expect(b"NORMAL")
    os.write(master, b"\x03\x03\x03\r")
    expect(b"ECDICT")
    os.write(master, b"\x03")
    expect(b"Translate")
    os.write(master, b"\x1b")
    expect(b"Choose")
    # Ctrl+C must neither exit nor choose C. Submitting still skips this question.
    os.write(master, b"\x03\x03\r")
    expect(b"Skipped")
    os.write(master, b"\x03\r")
    expect(b"ROUND COMPLETE")
    os.write(master, b"\x03:help\r")
    expect(b"Save selection and quit")
    os.write(master, b":q\r")


def quit_commands(master, expect):
    os.write(master, b":abq\r")
    expect(b"Unknown command")
    os.write(master, b":helx\x7fp\r")
    expect(b"Save selection and quit")
    os.write(master, b"\x1b")
    expect(b"Choose")
    os.write(master, b":wq\r")
    expect(b"Select a word or sentence first")
    os.write(master, b"vis:q!")
    expect(b":q!")
    os.write(master, b"\x03")
    expect(b"Swap ends")
    os.write(master, b":q")
    expect(b"Cancel")
    os.write(master, b"\x1b")
    expect(b"Swap ends")
    os.write(master, b":q\r")


def force_quit(master, expect):
    os.write(master, b"ggVj: q!")
    expect(b": q!")
    os.write(master, b"\r")


def save_quit(master, expect):
    os.write(master, b"vis:wq\r")
    expect(b"Sentence translation requires Codex")
    # Save two different answer words offline. Verify persistence after exit.
    os.write(master, b"vGb:w")
    expect(b"Cancel")
    os.write(master, b"\r")
    expect(b"Saved to Vocabulary")
    os.write(master, b"w:wq\r")


for scenario, count in [
    (exercise, 1), (interrupt_safety, 0), (quit_commands, 0), (force_quit, 0), (save_quit, 2)
]:
    with tempfile.TemporaryDirectory() as profile:
        run(profile, scenario, [("word",)] * count)
