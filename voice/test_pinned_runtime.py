"""Contract regressions run inside the voice image against the pinned engine."""
import base64
from importlib.util import find_spec
import unittest
from types import SimpleNamespace
from unittest.mock import patch

from overtchat_runtime import VoiceConnection, _connection, install_runtime_hooks

ENGINE_AVAILABLE = find_spec("speech_to_speech") is not None
if ENGINE_AVAILABLE:
    from speech_to_speech.LLM.base_openai_compatible_language_model import BaseOpenAICompatibleHandler
    from speech_to_speech.api.openai_realtime.service import RealtimeService
    from openai.types.realtime import SessionUpdateEvent
    from speech_to_speech.pipeline.speculative_turns import SpeculativeTurnTracker
    from speech_to_speech.pipeline.messages import EndOfResponse
    from speech_to_speech.TTS.openai_compatible_handler import OpenAICompatibleTTSHandler
    import numpy as np


@unittest.skipUnless(ENGINE_AVAILABLE, "run in the voice image for the pinned engine")
class PinnedRuntimeTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        # Exercise the real auth/registration hooks without inference.
        def process(handler, request):
            yield handler.model_name
        with patch.object(BaseOpenAICompatibleHandler, "process", process):
            install_runtime_hooks("test-secret")
            cls.process = staticmethod(BaseOpenAICompatibleHandler.process)

    def connection(self, ticket):
        connection = VoiceConnection(ticket)
        service = RealtimeService()
        token = _connection.set(connection)
        try:
            conn_id = service.register()
        finally:
            _connection.reset(token)
        config = service._state(conn_id).runtime_config
        return connection, service, conn_id, config

    def test_reused_handler_never_inherits_another_connections_ticket(self):
        handler = SimpleNamespace(model_name="overtchat", speculative_turns=None, _extra_body=None, cancel_scope=None)
        _, _, _, first = self.connection("first-ticket")
        _, _, _, second = self.connection("second-ticket")
        first.session.model = "browser-controlled"
        second.session.model = None
        self.assertEqual(list(self.process(handler, SimpleNamespace(runtime_config=first, response_key="first-response"))), ["first-ticket"])
        self.assertEqual(list(self.process(handler, SimpleNamespace(runtime_config=second, response_key="second-response"))), ["second-ticket"])
        self.assertEqual(handler.model_name, "overtchat")
        with self.assertRaisesRegex(RuntimeError, "authenticated connection"):
            list(self.process(handler, SimpleNamespace(runtime_config=SimpleNamespace())))

    def test_stale_speculation_cannot_start_a_provider_call(self):
        tracker = SpeculativeTurnTracker()
        tracker.observe("turn", 2)
        handler = SimpleNamespace(model_name="overtchat", speculative_turns=tracker,
                                  _extra_body=None, cancel_scope=None)
        _, _, _, config = self.connection("ticket")
        request = SimpleNamespace(runtime_config=config, response_key="response",
                                  turn_id="turn", turn_revision=1)
        output = list(self.process(handler, request))
        self.assertEqual(len(output), 1)
        self.assertIsInstance(output[0], EndOfResponse)
        request.turn_revision = 2
        self.assertEqual(list(self.process(handler, request)), ["ticket"])
        self.assertIsNone(handler._extra_body)

    def test_session_model_cannot_change_authorization(self):
        _, service, conn_id, config = self.connection("first-ticket")
        update = SessionUpdateEvent(type="session.update", session={"type": "realtime", "model": "second-ticket"})
        self.assertEqual(service.handle_session_update(conn_id, update).error.type, "invalid_session_model")
        self.assertEqual(config.session.model, "first-ticket")
        update = SessionUpdateEvent(type="session.update", session={"type": "realtime", "instructions": "Hi"})
        self.assertIsNone(service.handle_session_update(conn_id, update))
        self.assertEqual(config.session.model, "first-ticket")
        with self.assertRaisesRegex(RuntimeError, "authenticated connection"):
            RealtimeService().register()

    def test_speech_reaches_a_24_khz_client_sample_for_sample(self):
        # 10 kHz only survives if nothing on the way narrows speech to 16 kHz.
        seconds = np.arange(2400) / 24000
        speech = (8000 * np.sin(2 * np.pi * 3000 * seconds)
                  + 8000 * np.sin(2 * np.pi * 10000 * seconds)).astype("<i2")
        handler = OpenAICompatibleTTSHandler.__new__(OpenAICompatibleTTSHandler)
        handler.sample_rate, handler.blocksize = 24000, 512
        encoded = speech.tobytes()
        blocks = list(handler._decode_pcm_stream(iter([encoded[:1001], encoded[1001:]])))
        self.assertEqual({block.size for block in blocks}, {512})
        emitted = np.concatenate(blocks)
        np.testing.assert_array_equal(emitted[:speech.size], speech)
        self.assertFalse(emitted[speech.size:].any())

        _, service, conn_id, _ = self.connection("ticket")
        update = SessionUpdateEvent(type="session.update", session={
            "type": "realtime",
            "audio": {"output": {"format": {"type": "audio/pcm", "rate": 24000}}},
        })
        self.assertIsNone(service.handle_session_update(conn_id, update))
        events = service.encode_audio_chunk(conn_id, emitted.tobytes())
        delta = next(event for event in events if event.type == "response.output_audio.delta")
        self.assertEqual(base64.b64decode(delta.delta), emitted.tobytes())


if __name__ == "__main__":
    unittest.main()
