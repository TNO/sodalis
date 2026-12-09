from http.server import ThreadingHTTPServer
import os
from pathlib import Path

import numpy
import sherpa_onnx
from server import create_handler


class ParakeetTdt:
    def __init__(self):
        model_dir = Path(os.environ.get("PARAKEET_MODEL_DIR", "/models"))
        self.recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            str(model_dir / "encoder.int8.onnx"),
            str(model_dir / "decoder.int8.onnx"),
            str(model_dir / "joiner.int8.onnx"),
            str(model_dir / "tokens.txt"),
            num_threads=2,
            provider="cpu",
            decoding_method="greedy_search",
            model_type="nemo_transducer",
        )

    def transcribe(self, samples, language):
        stream = self.recognizer.create_stream()
        stream.accept_waveform(16000, numpy.frombuffer(samples, dtype=numpy.float32))
        self.recognizer.decode_stream(stream)
        return {"text": stream.result.text}


if __name__ == "__main__":
    ThreadingHTTPServer(
        (os.environ.get("PARAKEET_HOST", "0.0.0.0"), int(os.environ.get("PARAKEET_PORT", "8080"))),
        create_handler(ParakeetTdt()),
    ).serve_forever()
