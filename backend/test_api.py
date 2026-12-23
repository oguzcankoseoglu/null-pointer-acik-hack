"""Run from backend with python -m unittest -v. No network or model download."""

import io
import json
import subprocess
import sys
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch

import requests

if __package__:
    from . import main
    from .language import NextWords, summarize, words
else:
    import main
    from language import NextWords, summarize, words


class LanguageTests(unittest.TestCase):
    def test_turkish_casing_apostrophes_and_combining_marks(self):
        self.assertEqual(words("IŞIK İZMİR Ankara’da I\u0307yi!"), ["ışık", "izmir", "ankara'da", "iyi"])

    def test_next_words_are_alternatives_with_longest_context_first(self):
        model = NextWords("Bir gün yağmur yağdı. Bir gün kar yağdı. O gün güneş açtı.")
        data = model.predict("Bir gün")
        self.assertEqual(data["suggestions"], ["yağmur", "kar", "güneş"])
        self.assertTrue(data["prediction"].startswith("yağmur yağdı"))
        self.assertEqual(model.predict("O gün")["suggestions"][0], "güneş")
        self.assertEqual(len(model.predict("bilinmeyen")["suggestions"]), 3)

    def test_local_summary_preserves_sentence_order(self):
        sentences = ["Bugün hava güneşli.", "Martılar iskelede.", "İskelede vapur bekledim.",
                     "Martılar vapur yaklaştığında uçtu.", "Biletimi aldım.", "Evime döndüm."]
        result = summarize(" ".join(sentences))
        self.assertEqual(result, "Bugün hava güneşli. Martılar vapur yaklaştığında uçtu.")
        self.assertEqual(summarize("Tek cümle."), "Tek cümle.")
        self.assertEqual(summarize("Tekrar. Tekrar. Başka."), "Tekrar.")

    def test_import_needs_no_deep_learning_stack_or_server(self):
        command = "import main, MyModel, bert, tensor_tr, sys; assert not {'tensorflow','torch','transformers'} & set(sys.modules)"
        test = subprocess.run([sys.executable, "-c", command], cwd=Path(__file__).parent,
                              capture_output=True, timeout=10)
        self.assertEqual(test.returncode, 0, test.stderr)
        self.assertFalse(test.stdout)


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client = main.app.test_client()

    def assert_error(self, response, status):
        self.assertEqual(response.status_code, status)
        self.assertTrue(response.is_json)
        self.assertEqual(list(response.json), ["error"])
        self.assertTrue(response.json["error"])

    @patch.object(main.requests, "get")
    def test_local_actions_use_real_corpus_without_network_or_printing(self, request):
        output = io.StringIO()
        with redirect_stdout(output):
            one = self.client.post("/suggest", json={"text": "Güzel bir"})
            two = self.client.post("/suggest", data="GÜZEL BİR".encode(),
                                   content_type="text/plain; charset=UTF-8")
            summary = self.client.post("/summary", json={"text": "Bir kuş uçtu. Saat dört."})
        self.assertEqual(one.status_code, 200)
        self.assertEqual(one.json, two.json)
        self.assertEqual(len(set(one.json["suggestions"])), 3)
        self.assertEqual(one.json["prediction"].split()[0], one.json["suggestions"][0])
        self.assertEqual(len(one.json["prediction"].split()), 5)
        self.assertEqual(summary.status_code, 200)
        self.assertIn(summary.json["summary"], ["Bir kuş uçtu.", "Saat dört."])
        self.assertEqual(summary.headers["Cache-Control"], "no-store")
        self.assertFalse(output.getvalue())
        request.assert_not_called()

    @patch.object(main.requests, "get")
    def test_rejects_bad_input_before_lookup(self, request):
        for endpoint in ["/suggest", "/summary", "/paraphrase"]:
            for body in [{}, {"text": " "}, {"text": 1}, {"text": None}, [], {"text": "..."}]:
                self.assert_error(self.client.post(endpoint, json=body), 400)
            for data, kind in [(b"\x80", "text/plain"), (b"{", "application/json"),
                               (b"\x00word", "text/plain"), (br'{"text":"\ud800"}', "application/json")]:
                self.assert_error(self.client.post(endpoint, data=data, content_type=kind), 400)
            for kind in ["text/plain;charset=latin1", "application/x-www-form-urlencoded"]:
                self.assert_error(self.client.post(endpoint, data=b"x", content_type=kind), 415)
            self.assert_error(self.client.post(endpoint, json={"text": "b" * 10001}), 400)
            self.assert_error(self.client.post(endpoint, data=b"x" * 65537, content_type="text/plain"), 413)
            self.assert_error(self.client.get(endpoint), 405)
        self.assert_error(self.client.post("/paraphrase", json={"text": "ö" * 301}), 400)
        request.assert_not_called()

    def test_origin_guard_accepts_extension_and_local_client(self):
        for origin, expected in [("chrome-extension://" + "a" * 32, 200),
                                 ("http://localhost", 200), ("https://unknown.example", 403)]:
            response = self.client.post("/summary", json={"text": "Tek cümle."}, headers={"Origin": origin})
            self.assertEqual(response.status_code, expected)
            self.assertNotIn("Access-Control-Allow-Origin", response.headers)

    @patch.object(main.requests, "get")
    def test_ambiguous_requests_never_start_an_external_search(self, get):
        for data in ['{"text":"bir","text":"iki"}', '{"text":"bir","extra":false}',
                     '{"text":{"text":"iki"}}']:
            response = self.client.post("/paraphrase", data=data, content_type="application/json")
            self.assert_error(response, 400)
        crossed = self.client.post("/paraphrase", json={"text": "Deneme"},
                                   headers={"Sec-Fetch-Site": "cross-site"})
        self.assert_error(crossed, 403)
        self.assertEqual(self.client.get("/", base_url="http://other.example").status_code, 400)
        get.assert_not_called()

    def test_optional_mask_input_is_checked_before_model_import(self):
        if __package__:
            from .bert import fill_mask
        else:
            from bert import fill_mask
        for phrase in ["", "Bir söz", "[MASK] [MASK]", ("a" * 10_000) + "[MASK]"]:
            with self.assertRaises(ValueError):
                fill_mask(phrase)

    @patch.object(main, "local_model", side_effect=FileNotFoundError("path"))
    def test_missing_corpus(self, model):
        result = self.client.post("/suggest", json={"text": "Merhaba"})
        self.assert_error(result, 503)
        self.assertNotIn("path", result.json["error"])

    @patch.object(main.requests, "get")
    def test_phrase_lookup_uses_bounded_mediawiki_search(self, get):
        response = get.return_value.__enter__.return_value
        response.status_code = 200
        response.iter_content.return_value = [json.dumps({"query": {"search": [{"title": "Şair"}]}}).encode()]
        result = self.client.post("/paraphrase", json={"text": "Yarın güneş doğacak."})
        self.assertEqual(result.json, {"paraphrase": "Şair"})
        self.assertEqual(get.call_args.args[0], "https://tr.wikiquote.org/w/api.php")
        opts = get.call_args.kwargs
        self.assertEqual(opts["params"]["srsearch"], '"Yarın güneş doğacak."')
        self.assertEqual(opts["params"]["srlimit"], 1)
        self.assertFalse(opts["allow_redirects"])
        self.assertTrue(all(0 < n <= 5 for n in opts["timeout"]))

    @patch.object(main.requests, "get")
    def test_upstream_errors_are_safe_json(self, get):
        def check(status):
            result = self.client.post("/paraphrase", json={"text": "sensitive"})
            self.assert_error(result, status)
            self.assertNotIn("sensitive", result.json["error"])

        response = get.return_value.__enter__.return_value
        response.status_code = 200
        for data in [b"oops", b"{}", b"x" * 65537, b'{"query":{"search":[{}]}}']:
            response.iter_content.return_value = [data]
            check(502)
        response.iter_content.return_value = [b'{"query":{"search":[]}}']
        check(404)
        response.status_code = 429
        check(502)
        get.side_effect = requests.ConnectionError("sensitive")
        check(502)
        get.side_effect = requests.Timeout("sensitive")
        check(504)

    def test_browser_permissions_and_plain_content_policy(self):
        for path in ["/", "/index.js", "/draft.mjs"]:
            response = self.client.get(path)
            self.addCleanup(response.close)
            self.assertEqual(response.status_code, 200)
            policy = response.headers["Content-Security-Policy"]
            self.assertIn("frame-ancestors 'none'", policy)
            self.assertIn("default-src 'self'", policy)
            self.assertNotIn("unsafe-inline", policy)
            self.assertEqual(response.headers["Referrer-Policy"], "no-referrer")
            self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
            self.assertEqual(response.headers["X-Frame-Options"], "DENY")

    @patch.object(main.requests, "get")
    def test_external_titles_with_format_controls_are_rejected(self, get):
        response = get.return_value.__enter__.return_value
        response.status_code = 200
        for title in ["Ankara\n", "Şair\u202eabc", 11, None]:
            payload = {"query": {"search": [{"title": title}]}}
            response.iter_content.return_value = [json.dumps(payload).encode()]
            result = self.client.post("/paraphrase", json={"text": "Şair"})
            self.assert_error(result, 502)
