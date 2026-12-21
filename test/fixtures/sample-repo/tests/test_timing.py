import time
import threading

def busy_loop(ms):
    end = time.time() + ms / 1000.0
    while time.time() < end:
        pass

def test_timing():
    start = time.time()
    time.sleep(0.02)  # 20 ms
    busy_loop(15)     # short CPU bound
    elapsed = time.time() - start
    assert elapsed < 0.05, f"Took too long: {elapsed}"  # Fails under CPU load
