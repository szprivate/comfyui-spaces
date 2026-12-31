"""The listener thread must not die silently (host alive, port closed)."""
import unittest
from unittest import mock

from src.utils import agentY_server as srv


class _Dying:
    def __init__(self, exc):
        self.exc = exc
        self.closed = False

    def serve_forever(self):
        raise self.exc

    def server_close(self):
        self.closed = True


class ServeResilientTest(unittest.TestCase):
    def setUp(self):
        srv._server_failed = ""
        p = mock.patch.object(srv, "_host_log")
        self.log = p.start()
        self.addCleanup(p.stop)

    def test_rebinds_then_gives_up_with_a_reason(self):
        made = []

        def make(host, port, app, threaded):
            made.append(_Dying(OSError("boom")))
            return made[-1]

        srv._serve_resilient("127.0.0.1", 1, None, make=make, max_restarts=2, pause=0)
        self.assertEqual(len(made), 3)
        self.assertTrue(all(m.closed for m in made))
        self.assertIn("died 3 times", srv.server_failure())

    def test_bind_failure_is_retried_not_swallowed(self):
        calls = []

        def make(host, port, app, threaded):
            calls.append(1)
            raise OSError(10048, "address in use")

        srv._serve_resilient("127.0.0.1", 1, None, make=make, max_restarts=1, pause=0)
        self.assertEqual(len(calls), 2)
        self.assertTrue(srv.server_failure())



class PortSelection(unittest.TestCase):
    def test_listener_binds_next_port_without_displacing_existing_hosts(self):
        import socket
        import urllib.request
        import threading
        import contextlib

        def app(environ, start_response):
            start_response("200 OK", [("Content-Type", "text/plain")])
            return [b"ready"]

        with contextlib.ExitStack() as stack:
            # Find three adjacent available ports, keeping the first two busy.
            for _ in range(20):
                try:
                    first = stack.enter_context(socket.socket())
                    first.bind(("127.0.0.1", 0))
                    port = first.getsockname()[1]
                    if port > 65533:
                        continue
                    first.listen()
                    second = stack.enter_context(socket.socket())
                    second.bind(("127.0.0.1", port + 1))
                    second.listen()
                    with socket.socket() as check:
                        check.bind(("127.0.0.1", port + 2))
                    break
                except OSError:
                    continue
            else:
                self.skipTest("No three adjacent ports")
            listener = srv._bind_agent("127.0.0.1", port, app)
            stack.callback(listener.server_close)
            self.assertEqual(listener.server_port, port + 2)
            threading.Thread(target=listener.serve_forever, daemon=True).start()
            stack.callback(listener.shutdown)
            with urllib.request.urlopen(f"http://127.0.0.1:{port+2}/", timeout=3) as response:
                self.assertEqual(response.read(), b"ready")
            for busy in [first, second]:
                with socket.create_connection(busy.getsockname(), timeout=1):
                    busy.accept()[0].close()


if __name__ == "__main__":
    unittest.main()
