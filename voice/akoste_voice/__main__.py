"""Starts the voice: it listens at once and is ready once the model is loaded (``GET /ready``)."""

from __future__ import annotations

import logging
import os
import threading

from .server import Narrator, serve


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    narrator = Narrator()
    model = os.environ.get("KOKORO_MODEL", "/models/kokoro.onnx")
    voices = os.environ.get("KOKORO_VOICES", "/models/voices.bin")

    def load() -> None:
        try:
            from .kokoro_voice import KokoroVoice

            narrator.loaded(KokoroVoice(model, voices))
            logging.getLogger("akoste_voice").info("the voice is ready")
        except Exception:
            # A voice that cannot load never becomes ready: the process stops, and the cluster starts it again.
            logging.getLogger("akoste_voice").exception("the model could not be loaded")
            os._exit(1)

    threading.Thread(target=load, daemon=True).start()
    server = serve(narrator, os.environ.get("HOST", "0.0.0.0"), int(os.environ.get("PORT", "10001")))
    server.serve_forever()


if __name__ == "__main__":
    main()
