"""CPU limit must track the server wall-clock budget, not a fixed constant."""
import os
import unittest
from unittest import mock

from aeroforge_integration.exec_limited import cpu_limit_seconds


class CpuLimitTests(unittest.TestCase):
    def test_default_matches_server_wall_budget(self):
        with mock.patch.dict(os.environ, {}, clear=True):
            # Server: timeout 1800 -> waits 1800 + 120 before SIGTERM.
            self.assertEqual(cpu_limit_seconds(), (1920, 3720))

    def test_large_timeout_raises_limit_instead_of_contradicting_config(self):
        with mock.patch.dict(os.environ, {"AEROFORGE_SU2_TIMEOUT": "7200"}):
            soft, hard = cpu_limit_seconds()
            self.assertEqual((soft, hard), (7320, 14520))
            self.assertGreaterEqual(soft, 7200 + 120)

    def test_out_of_range_values_are_clamped_like_the_server(self):
        with mock.patch.dict(os.environ, {"AEROFORGE_SU2_TIMEOUT": "5"}):
            self.assertEqual(cpu_limit_seconds(), (150, 180))
        with mock.patch.dict(os.environ, {"AEROFORGE_SU2_TIMEOUT": "99999"}):
            self.assertEqual(cpu_limit_seconds(), (7320, 14520))

    def test_garbage_falls_back_to_the_server_default(self):
        with mock.patch.dict(os.environ, {"AEROFORGE_SU2_TIMEOUT": "not-a-number"}):
            self.assertEqual(cpu_limit_seconds(), (1920, 3720))


if __name__ == "__main__":
    unittest.main()
