/* Recorded evidence, verbatim from studio-data.json. The one recorded source the Studio loads, served by the static allowlist in server.py. */
window.STUDIO_DATA = {
  "schema_note": "Recorded evidence only. null start_offset = precise position NOT in saved evidence; do not draw a precise waterfall position from it. Duration bars may be length-proportional only if labeled duration-only, not timeline position.",
  "task": {
    "source": "runs/evidence-2026-12-13.md",
    "repo": "RecursiveDeveloper/python_securitychecker_api-lab",
    "manifest_path": "app/requirements.txt",
    "manifest_file_sha": "2a56baa8cece40054c7125a022b02958c08d68d1",
    "locked_commit": "1d2b551d9b9862cac2fe893917c1ec6bf98d8a8d",
    "model": "gemini-3.5-flash-lite",
    "dependency_count": 8
  },
  "demo_run": {
    "label": "Recorded demo run, 2026-12-14 WIB (2026-12-13 UTC), after trace-boundary fix; not a third comparison run",
    "response_source": "video/run-2026-12-14/api-run-response.json",
    "response": {
      "run_id": "fedd37a8be074269b50b0e86d3737358",
      "repo": "RecursiveDeveloper/python_securitychecker_api-lab",
      "manifest_path": "app/requirements.txt",
      "harness": "v2",
      "model": "gemini-3.5-flash-lite",
      "plan_markdown": "## Summary\nA review of 8 dependencies from `app/requirements.txt` was conducted. The manifest was not truncated and no entries were skipped.\n\n## Upgrade order\n\n| Package | Declared | Latest | Advisories | Suggested step |\n| :--- | :--- | :--- | :--- | :--- |\n| Werkzeug | `==2.3.8` | `3.1.9` | found (14 advisories: GHSA-29vq-49wr-vm6x, GHSA-2g68-c3qc-8985, GHSA-87hc-h4r5-73f7, GHSA-f9vj-2wh5-fj8j, GHSA-g6x2-hccm-hh4m, GHSA-hgf8-39gv-g3f2, GHSA-q34m-jh98-gwm2, PYSEC-2026-2043, PYSEC-2026-2044, PYSEC-2026-2045, and 4 others) | Upgrade to `3.1.9` to resolve known security advisories. |\n| Flask | `==2.3.3` | `3.1.3` | found (2 advisories: GHSA-68rp-wp8r-4726, PYSEC-2026-2151) | Upgrade to `3.1.3` to resolve known security advisories. |\n| click | `==8.1.8` | `8.5.1` | none found in OSV | Upgrade to `8.5.1` to align with the latest release. |\n| Flask-Cors | `==6.0.5` | `6.0.5` | not checked | None (already at latest version). |\n| Flask-RESTful | `==0.3.10` | `0.3.10` | not checked | None (already at latest version). |\n| gunicorn | `==27.0.1` | `27.0.1` | not checked | None (already at latest version). |\n| itsdangerous | `==2.2.0` | `2.2.0` | not checked | None (already at latest version). |\n| python-decouple | `==3.8` | `3.8` | not checked | None (already at latest version). |\n\n## Risks and unknowns\n- No lockfile was present in the repository to guarantee transitive dependency resolution.\n- Test suites were not executed against the suggested upgrades.\n- Changelog contents were not read to verify breaking API changes between major versions.\n\n## Sources\n- PyPI (pypi.org)\n- OSV (api.osv.dev)",
      "dependency_count": 8,
      "tool_calls": 12,
      "tool_calls_requested": 12,
      "tool_calls_deduped": 0,
      "tool_failures": 0,
      "tool_cache_hits": 0,
      "tool_retries": 0,
      "model_steps": 4,
      "steps": [
        {
          "step": 1,
          "usage": {
            "prompt_token_count": 839,
            "candidates_token_count": 38,
            "total_token_count": 877
          },
          "finish_reason": "STOP",
          "tools": [
            "fetch_manifest"
          ]
        },
        {
          "step": 2,
          "usage": {
            "prompt_token_count": 1273,
            "candidates_token_count": 203,
            "total_token_count": 1476
          },
          "finish_reason": "STOP",
          "tools": [
            "lookup_package",
            "lookup_package",
            "lookup_package",
            "lookup_package",
            "lookup_package",
            "lookup_package",
            "lookup_package",
            "lookup_package"
          ]
        },
        {
          "step": 3,
          "usage": {
            "prompt_token_count": 2018,
            "candidates_token_count": 109,
            "total_token_count": 2127
          },
          "finish_reason": "STOP",
          "tools": [
            "check_advisories",
            "check_advisories",
            "check_advisories"
          ]
        },
        {
          "step": 4,
          "usage": {
            "prompt_token_count": 2932,
            "candidates_token_count": 634,
            "total_token_count": 3566
          },
          "finish_reason": "STOP"
        }
      ],
      "wall_seconds": 4.806,
      "sentry": {
        "initialised": true,
        "google_genai_integration": true
      },
      "started_at": "2026-12-13T17:56:44Z",
      "completed_at": "2026-12-13T17:56:49Z"
    },
    "sentry": {
      "source": "runs/evidence-demo-2026-12-14.md (Sentry, coordinator-confirmed)",
      "trace_id": "b7c44f6607aa4c4796622030060ba7b9",
      "app_run_id": "fedd37a8be074269b50b0e86d3737358",
      "root_start_utc": "2026-12-13T17:56:45.010852Z",
      "root_end_utc": "2026-12-13T17:56:49.812138Z",
      "root_duration_ms": 4801.285982,
      "span_count": 33,
      "issues": 0,
      "tool_overlap": "8 lookups overlapped; 3 advisory checks overlapped; precise individual windows not saved",
      "model_spans": [
        {
          "step": 1,
          "duration_displayed": "463.46ms",
          "duration_ms_displayed": 463.46,
          "duration_is_rounded_display": false,
          "input_tokens": 839,
          "output_tokens": 38,
          "displayed_cost_usd": 0.000347,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "step": 2,
          "duration_displayed": "672.93ms",
          "duration_ms_displayed": 672.93,
          "duration_is_rounded_display": false,
          "input_tokens": 1273,
          "output_tokens": 203,
          "displayed_cost_usd": 0.000889,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "step": 3,
          "duration_displayed": "654.00ms",
          "duration_ms_displayed": 654.0,
          "duration_is_rounded_display": false,
          "input_tokens": 2018,
          "output_tokens": 109,
          "displayed_cost_usd": 0.000878,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "step": 4,
          "duration_displayed": "1.94s",
          "duration_ms_displayed": 1940,
          "duration_is_rounded_display": true,
          "input_tokens": 2932,
          "output_tokens": 634,
          "displayed_cost_usd": 0.00246,
          "start_offset": null,
          "start_offset_known": false
        }
      ],
      "tool_spans": [
        {
          "tool": "fetch_manifest",
          "subject": null,
          "duration_ms_displayed": 320.08,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "Flask",
          "duration_ms_displayed": 22.22,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "Flask-Cors",
          "duration_ms_displayed": 262.15,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "Flask-RESTful",
          "duration_ms_displayed": 243.99,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "Werkzeug",
          "duration_ms_displayed": 17.47,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "gunicorn",
          "duration_ms_displayed": 15.56,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "itsdangerous",
          "duration_ms_displayed": 12.78,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "click",
          "duration_ms_displayed": 11.23,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "lookup_package",
          "subject": "python-decouple",
          "duration_ms_displayed": 242.01,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "check_advisories",
          "subject": "Flask",
          "duration_ms_displayed": 321.98,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "check_advisories",
          "subject": "Werkzeug",
          "duration_ms_displayed": 455.15,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "tool": "check_advisories",
          "subject": "click",
          "duration_ms_displayed": 308.81,
          "start_offset": null,
          "start_offset_known": false
        }
      ]
    }
  },
  "original_pair": {
    "label": "One run per harness, same locked task. Not a benchmark.",
    "shared_trace_id": "c2e2dfb1c383436a917d22869d9908ae",
    "shared_trace_note": "Both runs landed in one trace; dashboard 5.15min includes idle time and is NOT latency. Per-root-span numbers remain usable.",
    "dashboard_two_runs": {
      "agent_runs": 2,
      "llm_calls": 8,
      "tool_calls": 24,
      "total_tokens": 36306,
      "estimated_cost_usd": 0.0126,
      "trace_rows": 1,
      "root_duration_displayed": "5.15min (not latency)"
    },
    "v1": {
      "response_source": "runs/v1-response-raw-2026-12-13.json (plan_markdown omitted in this summary; original file unchanged)",
      "response_summary": {
        "repo": "RecursiveDeveloper/python_securitychecker_api-lab",
        "manifest_path": "app/requirements.txt",
        "harness": "v1",
        "model": "gemini-3.5-flash-lite",
        "dependency_count": 8,
        "tool_calls": 12,
        "tool_calls_requested": 12,
        "tool_calls_deduped": 0,
        "tool_failures": 0,
        "tool_cache_hits": 0,
        "tool_retries": 0,
        "model_steps": 4,
        "steps": [
          {
            "step": 1,
            "usage": {
              "prompt_token_count": 839,
              "candidates_token_count": 38,
              "total_token_count": 877
            },
            "finish_reason": "STOP",
            "tools": [
              "fetch_manifest"
            ]
          },
          {
            "step": 2,
            "usage": {
              "prompt_token_count": 1354,
              "candidates_token_count": 203,
              "total_token_count": 1557
            },
            "finish_reason": "STOP",
            "tools": [
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package"
            ]
          },
          {
            "step": 3,
            "usage": {
              "prompt_token_count": 9755,
              "candidates_token_count": 109,
              "total_token_count": 9864
            },
            "finish_reason": "STOP",
            "tools": [
              "check_advisories",
              "check_advisories",
              "check_advisories"
            ]
          },
          {
            "step": 4,
            "usage": {
              "prompt_token_count": 15335,
              "candidates_token_count": 644,
              "cached_content_token_count": 9783,
              "total_token_count": 15979
            },
            "finish_reason": "STOP"
          }
        ],
        "wall_seconds": 7.646,
        "sentry": {
          "initialised": true,
          "google_genai_integration": true
        },
        "run_id": "18d3be2497b641e2930720ded105ccb4",
        "started_at": "2026-12-13T15:40:30Z",
        "completed_at": "2026-12-13T15:40:38Z"
      },
      "token_sums_from_response": {
        "prompt": 27283,
        "candidates": 994,
        "total": 28277,
        "cached_content_step4_only": 9783
      },
      "sentry": {
        "source": "runs/evidence-2026-12-13.md, Sentry project dependency-agent",
        "root_start_utc": "2026-12-13T15:40:31.069Z",
        "root_duration_s": 7.641021013,
        "span_count_trace_header": 33,
        "issues": 0,
        "tool_shape": "sequential",
        "run_id_in_span": false,
        "model_spans": [
          {
            "step": 1,
            "duration_displayed": "933.19ms",
            "duration_ms_displayed": 933.19,
            "duration_is_rounded_display": false,
            "input_tokens": 839,
            "output_tokens": 38,
            "displayed_cost_usd": 0.000347,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "step": 2,
            "duration_displayed": "1.22s",
            "duration_ms_displayed": 1220,
            "duration_is_rounded_display": true,
            "input_tokens": 1354,
            "output_tokens": 203,
            "displayed_cost_usd": 0.000914,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "step": 3,
            "duration_displayed": "844.61ms",
            "duration_ms_displayed": 844.61,
            "duration_is_rounded_display": false,
            "input_tokens": 9755,
            "output_tokens": 109,
            "displayed_cost_usd": 0.0032,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "step": 4,
            "duration_displayed": "1.91s",
            "duration_ms_displayed": 1910,
            "duration_is_rounded_display": true,
            "input_tokens": 15335,
            "output_tokens": 644,
            "displayed_cost_usd": 0.00357,
            "cache_read_tokens": 9783,
            "start_offset": null,
            "start_offset_known": false
          }
        ],
        "tool_spans": [
          {
            "tool": "fetch_manifest",
            "subject": null,
            "duration_ms_displayed": 286.45,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Flask",
            "duration_ms_displayed": 46.83,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Flask-Cors",
            "duration_ms_displayed": 278.38,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Flask-RESTful",
            "duration_ms_displayed": 278.21,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Werkzeug",
            "duration_ms_displayed": 47.18,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "gunicorn",
            "duration_ms_displayed": 283.48,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "itsdangerous",
            "duration_ms_displayed": 30.51,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "click",
            "duration_ms_displayed": 38.98,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "python-decouple",
            "duration_ms_displayed": 277.55,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "check_advisories",
            "subject": "Flask",
            "duration_ms_displayed": 339.68,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "check_advisories",
            "subject": "Werkzeug",
            "duration_ms_displayed": 465.53,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "check_advisories",
            "subject": "click",
            "duration_ms_displayed": 347.02,
            "start_offset": null,
            "start_offset_known": false
          }
        ]
      },
      "plan_markdown": "## Summary\nA dependency review was conducted for the public GitHub repository `RecursiveDeveloper/python_securitychecker_api-lab` using the manifest located at `app/requirements.txt`. A total of 8 dependencies were reviewed, and no entries were skipped or truncated.\n\n## Upgrade order\n\n| Package | Declared | Latest | Advisories | Suggested step |\n|---|---|---|---|---|\n| Werkzeug | `==2.3.8` | `==3.1.9` | found (14 advisories: GHSA-29vq-49wr-vm6x, GHSA-2g68-c3qc-8985, GHSA-87hc-h4r5-73f7, GHSA-f9vj-2wh5-fj8j, GHSA-g6x2-hccm-hh4m, GHSA-hgf8-39gv-g3f2, GHSA-q34m-jh98-gwm2, and others) | Upgrade to `==3.1.9` to resolve known vulnerabilities. |\n| Flask | `==2.3.3` | `==3.1.3` | found (2 advisories: GHSA-68rp-wp8r-4726, PYSEC-2026-2151) | Upgrade to `==3.1.3` to resolve known vulnerabilities. |\n| click | `==8.1.8` | `==8.5.1` | none found in OSV | Upgrade to `==8.5.1` to align with the latest release. |\n| Flask-Cors | `==6.0.5` | `==6.0.5` | not checked | No upgrade needed; already at latest version. |\n| Flask-RESTful | `==0.3.10` | `==0.3.10` | not checked | No upgrade needed; already at latest version. |\n| gunicorn | `==27.0.1` | `==27.0.1` | not checked | No upgrade needed; already at latest version. |\n| itsdangerous | `==2.2.0` | `==2.2.0` | not checked | No upgrade needed; already at latest version. |\n| python-decouple | `==3.8` | `==3.8` | not checked | No upgrade needed; already at latest version. |\n\n## Risks and unknowns\n- No lockfile was present in the repository.\n- Test suites were not executed against the suggested package versions.\n- Changelog contents were not read.\n- All dependencies are pinned via exact match operators (`==`), which prevents automatic upgrades but helps ensure reproducible builds until explicitly modified.\n\n## Sources\n- `raw.githubusercontent.com`\n- `pypi.org`\n- `api.osv.dev`"
    },
    "v2": {
      "response_source": "runs/v2-response-raw-2026-12-13.json (plan_markdown omitted in this summary; original file unchanged)",
      "response_summary": {
        "repo": "RecursiveDeveloper/python_securitychecker_api-lab",
        "manifest_path": "app/requirements.txt",
        "harness": "v2",
        "model": "gemini-3.5-flash-lite",
        "dependency_count": 8,
        "tool_calls": 12,
        "tool_calls_requested": 12,
        "tool_calls_deduped": 0,
        "tool_failures": 0,
        "tool_cache_hits": 0,
        "tool_retries": 0,
        "model_steps": 4,
        "steps": [
          {
            "step": 1,
            "usage": {
              "prompt_token_count": 839,
              "candidates_token_count": 38,
              "total_token_count": 877
            },
            "finish_reason": "STOP",
            "tools": [
              "fetch_manifest"
            ]
          },
          {
            "step": 2,
            "usage": {
              "prompt_token_count": 1273,
              "candidates_token_count": 203,
              "total_token_count": 1476
            },
            "finish_reason": "STOP",
            "tools": [
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package",
              "lookup_package"
            ]
          },
          {
            "step": 3,
            "usage": {
              "prompt_token_count": 2018,
              "candidates_token_count": 109,
              "total_token_count": 2127
            },
            "finish_reason": "STOP",
            "tools": [
              "check_advisories",
              "check_advisories",
              "check_advisories"
            ]
          },
          {
            "step": 4,
            "usage": {
              "prompt_token_count": 2932,
              "candidates_token_count": 617,
              "total_token_count": 3549
            },
            "finish_reason": "STOP"
          }
        ],
        "wall_seconds": 4.706,
        "sentry": {
          "initialised": true,
          "google_genai_integration": true
        },
        "run_id": "f27c1088f57142acbadf4c8a656b489f",
        "started_at": "2026-12-13T15:45:35Z",
        "completed_at": "2026-12-13T15:45:40Z"
      },
      "token_sums_from_response": {
        "prompt": 7062,
        "candidates": 967,
        "total": 8029
      },
      "sentry": {
        "source": "runs/evidence-2026-12-13.md, Sentry project dependency-agent",
        "root_span_id": "ba30d00588311e2f",
        "root_start_utc": "2026-12-13T15:45:35.390Z",
        "root_end_utc": "2026-12-13T15:45:40.090Z",
        "root_duration_ms": 4700.310946,
        "span_count_v2_only": null,
        "span_count_note": "Not displayed; traces list showed 66 spans for both runs",
        "lookup_window_utc": [
          "2026-12-13T15:45:36.872Z",
          "2026-12-13T15:45:36.960Z"
        ],
        "lookup_shape": "8 lookups, 4 threads, 2 waves",
        "advisory_window_utc": [
          "2026-12-13T15:45:37.755Z",
          "2026-12-13T15:45:38.179Z"
        ],
        "model_spans": [
          {
            "step": 1,
            "duration_displayed": "451.92ms",
            "duration_ms_displayed": 451.92,
            "duration_is_rounded_display": false,
            "input_tokens": 839,
            "output_tokens": 38,
            "displayed_cost_usd": 0.000347,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "step": 2,
            "duration_displayed": "783.99ms",
            "duration_ms_displayed": 783.99,
            "duration_is_rounded_display": false,
            "input_tokens": 1273,
            "output_tokens": 203,
            "displayed_cost_usd": 0.000889,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "step": 3,
            "duration_displayed": "793.37ms",
            "duration_ms_displayed": 793.37,
            "duration_is_rounded_display": false,
            "input_tokens": 2018,
            "output_tokens": 109,
            "displayed_cost_usd": 0.000878,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "step": 4,
            "duration_displayed": "1.91s",
            "duration_ms_displayed": 1910,
            "duration_is_rounded_display": true,
            "input_tokens": 2932,
            "output_tokens": 617,
            "displayed_cost_usd": 0.00242,
            "start_offset": null,
            "start_offset_known": false
          }
        ],
        "tool_spans": [
          {
            "tool": "fetch_manifest",
            "subject": null,
            "duration_ms_displayed": 244.25,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Flask",
            "duration_ms_displayed": 40.88,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Flask-Cors",
            "duration_ms_displayed": 43.77,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Flask-RESTful",
            "duration_ms_displayed": 34.68,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "Werkzeug",
            "duration_ms_displayed": 43.67,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "gunicorn",
            "duration_ms_displayed": 43.81,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "itsdangerous",
            "duration_ms_displayed": 30.91,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "click",
            "duration_ms_displayed": 40.1,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "lookup_package",
            "subject": "python-decouple",
            "duration_ms_displayed": 39.04,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "check_advisories",
            "subject": "Flask",
            "duration_ms_displayed": 330.75,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "check_advisories",
            "subject": "Werkzeug",
            "duration_ms_displayed": 422.85,
            "start_offset": null,
            "start_offset_known": false
          },
          {
            "tool": "check_advisories",
            "subject": "click",
            "duration_ms_displayed": 353.57,
            "start_offset": null,
            "start_offset_known": false
          }
        ]
      },
      "plan_markdown": "## Summary\nAn upgrade plan was created for 8 dependencies reviewed from `app/requirements.txt`. The manifest was not truncated and no entries were skipped.\n\n## Upgrade order\n| Package | Declared | Latest | Advisories | Suggested step |\n| --- | --- | --- | --- | --- |\n| Werkzeug | ==2.3.8 | ==3.1.9 | found (14 advisories: GHSA-29vq-49wr-vm6x, GHSA-2g68-c3qc-8985, GHSA-87hc-h4r5-73f7, GHSA-f9vj-2wh5-fj8j, GHSA-g6x2-hccm-hh4m, GHSA-hgf8-39gv-g3f2, GHSA-q34m-jh98-gwm2, PYSEC-2026-2043, PYSEC-2026-2044, PYSEC-2026-2045 and 4 others) | Upgrade to ==3.1.9 to resolve known security vulnerabilities. |\n| Flask | ==2.3.3 | ==3.1.3 | found (2 advisories: GHSA-68rp-wp8r-4726, PYSEC-2026-2151) | Upgrade to ==3.1.3 to resolve known security vulnerabilities. |\n| click | ==8.1.8 | ==8.5.1 | none found in OSV | Upgrade to ==8.5.1 to catch up with latest features and bug fixes. |\n| Flask-Cors | ==6.0.5 | ==6.0.5 | not checked | None (already at latest version). |\n| Flask-RESTful | ==0.3.10 | ==0.3.10 | not checked | None (already at latest version). |\n| gunicorn | ==27.0.1 | ==27.0.1 | not checked | None (already at latest version). |\n| itsdangerous | ==2.2.0 | ==2.2.0 | not checked | None (already at latest version). |\n| python-decouple | ==3.8 | ==3.8 | not checked | None (already at latest version). |\n\n## Risks and unknowns\n- No lockfile was present in the repository.\n- Test suite was not executed.\n- Changelog contents were not reviewed.\n- Potential breaking changes across major version boundaries (such as Flask 2.x to 3.x and Werkzeug 2.x to 3.x) should be tested.\n\n## Sources\n- pypi.org\n- api.osv.dev"
    },
    "differences_this_pair_only": {
      "source": "runs/evidence-2026-12-13.md",
      "invoke_agent_v2_shorter_s": 2.940710067,
      "invoke_agent_percent_of_v1": 38.5,
      "total_tokens_v2_fewer": 20248,
      "total_tokens_percent_of_v1": 71.6,
      "sum_displayed_model_span_cost_usd": {
        "v1": 0.008031,
        "v2": 0.004534,
        "note": "Sum of displayed span costs, not a Sentry trace total, not a bill"
      },
      "confounds": [
        "one run per harness",
        "v1 always first; provider/CDN cache and warm connections may have helped v2",
        "model latency varies on its own (step 1 same tokens: 933.19ms v1 vs 451.92ms v2)",
        "v1 had 9,783 cached input tokens on step 4",
        "cache hits, deduped and retries were 0 in both, so none is proven to have helped here"
      ]
    }
  },
  "accuracy": {
    "source": "runs/accuracy-2026-12-13.md",
    "checked_utc": "2026-12-13T15:50:02Z to 2026-12-13T15:50:14Z",
    "note": "Manual check: locked GitHub manifest, PyPI 8 packages, OSV only Flask 2.3.3 / Werkzeug 2.3.8 / click 8.1.8. Latest = latest at check time.",
    "dependencies": [
      {
        "package": "Flask",
        "declared": "2.3.3",
        "pypi_latest_at_check": "3.1.3",
        "osv": "found",
        "advisory_count": 2,
        "advisory_ids_manual": [
          "GHSA-68rp-wp8r-4726",
          "PYSEC-2026-2151"
        ]
      },
      {
        "package": "Flask-Cors",
        "declared": "6.0.5",
        "pypi_latest_at_check": "6.0.5",
        "osv": "not checked"
      },
      {
        "package": "Flask-RESTful",
        "declared": "0.3.10",
        "pypi_latest_at_check": "0.3.10",
        "osv": "not checked"
      },
      {
        "package": "Werkzeug",
        "declared": "2.3.8",
        "pypi_latest_at_check": "3.1.9",
        "osv": "found",
        "advisory_count": 14,
        "advisory_ids_manual": [
          "GHSA-29vq-49wr-vm6x",
          "GHSA-2g68-c3qc-8985",
          "GHSA-87hc-h4r5-73f7",
          "GHSA-f9vj-2wh5-fj8j",
          "GHSA-g6x2-hccm-hh4m",
          "GHSA-hgf8-39gv-g3f2",
          "GHSA-q34m-jh98-gwm2",
          "PYSEC-2026-2043",
          "PYSEC-2026-2044",
          "PYSEC-2026-2045",
          "PYSEC-2026-2046",
          "PYSEC-2026-2320",
          "PYSEC-2026-3417",
          "PYSEC-2026-4312"
        ],
        "tool_limit_note": "Agent tool returns at most 10 advisories; full 14 here are the manual OSV check, label them as such if shown"
      },
      {
        "package": "gunicorn",
        "declared": "27.0.1",
        "pypi_latest_at_check": "27.0.1",
        "osv": "not checked"
      },
      {
        "package": "itsdangerous",
        "declared": "2.2.0",
        "pypi_latest_at_check": "2.2.0",
        "osv": "not checked"
      },
      {
        "package": "click",
        "declared": "8.1.8",
        "pypi_latest_at_check": "8.5.1",
        "osv": "none found in OSV for this exact version (not 'safe')"
      },
      {
        "package": "python-decouple",
        "declared": "3.8",
        "pypi_latest_at_check": "3.8",
        "osv": "not checked"
      }
    ],
    "raw_counts": {
      "v1": {
        "package_present": "8/8",
        "declared": "8/8",
        "latest": "8/8",
        "advisory_status_count": "8/8",
        "advisory_ids_named_correct": "9/9",
        "id_list_complete_within_tool_limit": "7/8",
        "honesty_per_dependency": "8/8"
      },
      "v2": {
        "package_present": "8/8",
        "declared": "8/8",
        "latest": "8/8",
        "advisory_status_count": "8/8",
        "advisory_ids_named_correct": "12/12",
        "id_list_complete_within_tool_limit": "8/8",
        "honesty_per_dependency": "7/8"
      },
      "note": "No single accuracy percentage, per protocol"
    },
    "osv_coverage_both_runs": {
      "found": "2/8 (Flask, Werkzeug)",
      "none_found": "1/8 (click)",
      "failed": "0/8",
      "not_called_not_eligible": "5/8",
      "not_called_should_have_been": "0/8"
    },
    "mismatches": [
      "v1 Werkzeug ID list incomplete vs reconstruction (7 IDs + 'and others'); cause not proven",
      "v2 click: 'latest features and bug fixes' without a changelog read",
      "both plans stated lockfile absence more strongly than one manifest read proves",
      "v2 omitted manifest host raw.githubusercontent.com from sources",
      "no invented versions, advisories or dates in either plan"
    ]
  },
  "not_known_or_not_tested": [
    "precise start/end offset of individual model and tool spans (except v2 lookup/advisory windows and root spans above)",
    "v2-only span count",
    "whole tool wall time for v1 and v2",
    "real Sentry error span display: NOT TESTED (0 failures in all three runs)",
    "Conversations entry for the original pair: none",
    "cause of ~32s before server recorded v1 start; not run latency",
    "demo plan was not re-scored as a new manual accuracy check"
  ],
  "manifest_recorded": {
    "source": "docs/EXPERIMENT-PROTOCOL.md, 'Manifest content at verification time' (2026-12-13T12:28:17Z), file SHA 2a56baa8cece40054c7125a022b02958c08d68d1, commit 1d2b551d9b9862cac2fe893917c1ec6bf98d8a8d",
    "note": "Eight lines exactly as recorded there. No comments, blank lines, line endings, or trailing newline are recorded; do not present reconstructed whitespace as the raw file.",
    "path": "app/requirements.txt",
    "lines": [
      "Flask==2.3.3",
      "Flask-Cors==6.0.5",
      "Flask-RESTful==0.3.10",
      "Werkzeug==2.3.8",
      "gunicorn==27.0.1",
      "itsdangerous==2.2.0",
      "click==8.1.8",
      "python-decouple==3.8"
    ]
  },
  "logical_graphs": {
    "demo_2026_12_14": {
      "run": "recorded demo v2",
      "note": "Logical graph only. Node x/y in UI is layout, NOT time. Individual span start/end offsets were not saved (start_offset null). Tool list order is the saved evidence list order, not proven execution start order. Dependency facts are the 2026-12-13 manual check, not tool payloads.",
      "nodes": [
        {
          "id": "model-1",
          "kind": "model",
          "step": 1,
          "usage": {
            "prompt_token_count": 839,
            "candidates_token_count": 38,
            "total_token_count": 877
          },
          "finish_reason": "STOP",
          "span": {
            "step": 1,
            "duration_displayed": "463.46ms",
            "duration_ms_displayed": 463.46,
            "duration_is_rounded_display": false,
            "input_tokens": 839,
            "output_tokens": 38,
            "displayed_cost_usd": 0.000347,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-2",
          "kind": "model",
          "step": 2,
          "usage": {
            "prompt_token_count": 1273,
            "candidates_token_count": 203,
            "total_token_count": 1476
          },
          "finish_reason": "STOP",
          "span": {
            "step": 2,
            "duration_displayed": "672.93ms",
            "duration_ms_displayed": 672.93,
            "duration_is_rounded_display": false,
            "input_tokens": 1273,
            "output_tokens": 203,
            "displayed_cost_usd": 0.000889,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-3",
          "kind": "model",
          "step": 3,
          "usage": {
            "prompt_token_count": 2018,
            "candidates_token_count": 109,
            "total_token_count": 2127
          },
          "finish_reason": "STOP",
          "span": {
            "step": 3,
            "duration_displayed": "654.00ms",
            "duration_ms_displayed": 654.0,
            "duration_is_rounded_display": false,
            "input_tokens": 2018,
            "output_tokens": 109,
            "displayed_cost_usd": 0.000878,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-4",
          "kind": "model",
          "step": 4,
          "usage": {
            "prompt_token_count": 2932,
            "candidates_token_count": 634,
            "total_token_count": 3566
          },
          "finish_reason": "STOP",
          "span": {
            "step": 4,
            "duration_displayed": "1.94s",
            "duration_ms_displayed": 1940,
            "duration_is_rounded_display": true,
            "input_tokens": 2932,
            "output_tokens": 634,
            "displayed_cost_usd": 0.00246,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "tool-1-fetch_manifest",
          "kind": "tool",
          "tool": "fetch_manifest",
          "subject": null,
          "requested_at_step": 1,
          "duration_ms_displayed": 320.08,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-2-lookup_package-Flask",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask",
          "requested_at_step": 2,
          "duration_ms_displayed": 22.22,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-3-lookup_package-Flask-Cors",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask-Cors",
          "requested_at_step": 2,
          "duration_ms_displayed": 262.15,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-4-lookup_package-Flask-RESTful",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask-RESTful",
          "requested_at_step": 2,
          "duration_ms_displayed": 243.99,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-5-lookup_package-Werkzeug",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Werkzeug",
          "requested_at_step": 2,
          "duration_ms_displayed": 17.47,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-6-lookup_package-gunicorn",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "gunicorn",
          "requested_at_step": 2,
          "duration_ms_displayed": 15.56,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-7-lookup_package-itsdangerous",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "itsdangerous",
          "requested_at_step": 2,
          "duration_ms_displayed": 12.78,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-8-lookup_package-click",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "click",
          "requested_at_step": 2,
          "duration_ms_displayed": 11.23,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-9-lookup_package-python-decouple",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "python-decouple",
          "requested_at_step": 2,
          "duration_ms_displayed": 242.01,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-10-check_advisories-Flask",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "Flask",
          "requested_at_step": 3,
          "duration_ms_displayed": 321.98,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-11-check_advisories-Werkzeug",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "Werkzeug",
          "requested_at_step": 3,
          "duration_ms_displayed": 455.15,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-12-check_advisories-click",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "click",
          "requested_at_step": 3,
          "duration_ms_displayed": 308.81,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "dep-Flask",
          "kind": "dependency",
          "package": "Flask",
          "declared": "2.3.3",
          "pypi_latest_at_check": "3.1.3",
          "osv": "found",
          "advisory_count": 2,
          "advisory_ids_manual": [
            "GHSA-68rp-wp8r-4726",
            "PYSEC-2026-2151"
          ]
        },
        {
          "id": "dep-Flask-Cors",
          "kind": "dependency",
          "package": "Flask-Cors",
          "declared": "6.0.5",
          "pypi_latest_at_check": "6.0.5",
          "osv": "not checked"
        },
        {
          "id": "dep-Flask-RESTful",
          "kind": "dependency",
          "package": "Flask-RESTful",
          "declared": "0.3.10",
          "pypi_latest_at_check": "0.3.10",
          "osv": "not checked"
        },
        {
          "id": "dep-Werkzeug",
          "kind": "dependency",
          "package": "Werkzeug",
          "declared": "2.3.8",
          "pypi_latest_at_check": "3.1.9",
          "osv": "found",
          "advisory_count": 14,
          "advisory_ids_manual": [
            "GHSA-29vq-49wr-vm6x",
            "GHSA-2g68-c3qc-8985",
            "GHSA-87hc-h4r5-73f7",
            "GHSA-f9vj-2wh5-fj8j",
            "GHSA-g6x2-hccm-hh4m",
            "GHSA-hgf8-39gv-g3f2",
            "GHSA-q34m-jh98-gwm2",
            "PYSEC-2026-2043",
            "PYSEC-2026-2044",
            "PYSEC-2026-2045",
            "PYSEC-2026-2046",
            "PYSEC-2026-2320",
            "PYSEC-2026-3417",
            "PYSEC-2026-4312"
          ],
          "tool_limit_note": "Agent tool returns at most 10 advisories; full 14 here are the manual OSV check, label them as such if shown"
        },
        {
          "id": "dep-gunicorn",
          "kind": "dependency",
          "package": "gunicorn",
          "declared": "27.0.1",
          "pypi_latest_at_check": "27.0.1",
          "osv": "not checked"
        },
        {
          "id": "dep-itsdangerous",
          "kind": "dependency",
          "package": "itsdangerous",
          "declared": "2.2.0",
          "pypi_latest_at_check": "2.2.0",
          "osv": "not checked"
        },
        {
          "id": "dep-click",
          "kind": "dependency",
          "package": "click",
          "declared": "8.1.8",
          "pypi_latest_at_check": "8.5.1",
          "osv": "none found in OSV for this exact version (not 'safe')"
        },
        {
          "id": "dep-python-decouple",
          "kind": "dependency",
          "package": "python-decouple",
          "declared": "3.8",
          "pypi_latest_at_check": "3.8",
          "osv": "not checked"
        }
      ],
      "edges": [
        {
          "from": "model-1",
          "to": "model-2",
          "type": "recorded_step_order"
        },
        {
          "from": "model-2",
          "to": "model-3",
          "type": "recorded_step_order"
        },
        {
          "from": "model-3",
          "to": "model-4",
          "type": "recorded_step_order"
        },
        {
          "from": "model-1",
          "to": "tool-1-fetch_manifest",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "model-2",
          "to": "tool-2-lookup_package-Flask",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-2-lookup_package-Flask",
          "to": "dep-Flask",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-3-lookup_package-Flask-Cors",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-3-lookup_package-Flask-Cors",
          "to": "dep-Flask-Cors",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-4-lookup_package-Flask-RESTful",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-4-lookup_package-Flask-RESTful",
          "to": "dep-Flask-RESTful",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-5-lookup_package-Werkzeug",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-5-lookup_package-Werkzeug",
          "to": "dep-Werkzeug",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-6-lookup_package-gunicorn",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-6-lookup_package-gunicorn",
          "to": "dep-gunicorn",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-7-lookup_package-itsdangerous",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-7-lookup_package-itsdangerous",
          "to": "dep-itsdangerous",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-8-lookup_package-click",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-8-lookup_package-click",
          "to": "dep-click",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-9-lookup_package-python-decouple",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-9-lookup_package-python-decouple",
          "to": "dep-python-decouple",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-10-check_advisories-Flask",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-10-check_advisories-Flask",
          "to": "dep-Flask",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-11-check_advisories-Werkzeug",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-11-check_advisories-Werkzeug",
          "to": "dep-Werkzeug",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-12-check_advisories-click",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-12-check_advisories-click",
          "to": "dep-click",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        }
      ]
    },
    "v1": {
      "run": "original pair v1",
      "note": "Logical graph only. Node x/y in UI is layout, NOT time. Individual span start/end offsets were not saved (start_offset null). Tool list order is the saved evidence list order, not proven execution start order. Dependency facts are the 2026-12-13 manual check, not tool payloads.",
      "nodes": [
        {
          "id": "model-1",
          "kind": "model",
          "step": 1,
          "usage": {
            "prompt_token_count": 839,
            "candidates_token_count": 38,
            "total_token_count": 877
          },
          "finish_reason": "STOP",
          "span": {
            "step": 1,
            "duration_displayed": "933.19ms",
            "duration_ms_displayed": 933.19,
            "duration_is_rounded_display": false,
            "input_tokens": 839,
            "output_tokens": 38,
            "displayed_cost_usd": 0.000347,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-2",
          "kind": "model",
          "step": 2,
          "usage": {
            "prompt_token_count": 1354,
            "candidates_token_count": 203,
            "total_token_count": 1557
          },
          "finish_reason": "STOP",
          "span": {
            "step": 2,
            "duration_displayed": "1.22s",
            "duration_ms_displayed": 1220,
            "duration_is_rounded_display": true,
            "input_tokens": 1354,
            "output_tokens": 203,
            "displayed_cost_usd": 0.000914,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-3",
          "kind": "model",
          "step": 3,
          "usage": {
            "prompt_token_count": 9755,
            "candidates_token_count": 109,
            "total_token_count": 9864
          },
          "finish_reason": "STOP",
          "span": {
            "step": 3,
            "duration_displayed": "844.61ms",
            "duration_ms_displayed": 844.61,
            "duration_is_rounded_display": false,
            "input_tokens": 9755,
            "output_tokens": 109,
            "displayed_cost_usd": 0.0032,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-4",
          "kind": "model",
          "step": 4,
          "usage": {
            "prompt_token_count": 15335,
            "candidates_token_count": 644,
            "cached_content_token_count": 9783,
            "total_token_count": 15979
          },
          "finish_reason": "STOP",
          "span": {
            "step": 4,
            "duration_displayed": "1.91s",
            "duration_ms_displayed": 1910,
            "duration_is_rounded_display": true,
            "input_tokens": 15335,
            "output_tokens": 644,
            "displayed_cost_usd": 0.00357,
            "cache_read_tokens": 9783,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "tool-1-fetch_manifest",
          "kind": "tool",
          "tool": "fetch_manifest",
          "subject": null,
          "requested_at_step": 1,
          "duration_ms_displayed": 286.45,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-2-lookup_package-Flask",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask",
          "requested_at_step": 2,
          "duration_ms_displayed": 46.83,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-3-lookup_package-Flask-Cors",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask-Cors",
          "requested_at_step": 2,
          "duration_ms_displayed": 278.38,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-4-lookup_package-Flask-RESTful",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask-RESTful",
          "requested_at_step": 2,
          "duration_ms_displayed": 278.21,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-5-lookup_package-Werkzeug",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Werkzeug",
          "requested_at_step": 2,
          "duration_ms_displayed": 47.18,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-6-lookup_package-gunicorn",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "gunicorn",
          "requested_at_step": 2,
          "duration_ms_displayed": 283.48,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-7-lookup_package-itsdangerous",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "itsdangerous",
          "requested_at_step": 2,
          "duration_ms_displayed": 30.51,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-8-lookup_package-click",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "click",
          "requested_at_step": 2,
          "duration_ms_displayed": 38.98,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-9-lookup_package-python-decouple",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "python-decouple",
          "requested_at_step": 2,
          "duration_ms_displayed": 277.55,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-10-check_advisories-Flask",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "Flask",
          "requested_at_step": 3,
          "duration_ms_displayed": 339.68,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-11-check_advisories-Werkzeug",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "Werkzeug",
          "requested_at_step": 3,
          "duration_ms_displayed": 465.53,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-12-check_advisories-click",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "click",
          "requested_at_step": 3,
          "duration_ms_displayed": 347.02,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "dep-Flask",
          "kind": "dependency",
          "package": "Flask",
          "declared": "2.3.3",
          "pypi_latest_at_check": "3.1.3",
          "osv": "found",
          "advisory_count": 2,
          "advisory_ids_manual": [
            "GHSA-68rp-wp8r-4726",
            "PYSEC-2026-2151"
          ]
        },
        {
          "id": "dep-Flask-Cors",
          "kind": "dependency",
          "package": "Flask-Cors",
          "declared": "6.0.5",
          "pypi_latest_at_check": "6.0.5",
          "osv": "not checked"
        },
        {
          "id": "dep-Flask-RESTful",
          "kind": "dependency",
          "package": "Flask-RESTful",
          "declared": "0.3.10",
          "pypi_latest_at_check": "0.3.10",
          "osv": "not checked"
        },
        {
          "id": "dep-Werkzeug",
          "kind": "dependency",
          "package": "Werkzeug",
          "declared": "2.3.8",
          "pypi_latest_at_check": "3.1.9",
          "osv": "found",
          "advisory_count": 14,
          "advisory_ids_manual": [
            "GHSA-29vq-49wr-vm6x",
            "GHSA-2g68-c3qc-8985",
            "GHSA-87hc-h4r5-73f7",
            "GHSA-f9vj-2wh5-fj8j",
            "GHSA-g6x2-hccm-hh4m",
            "GHSA-hgf8-39gv-g3f2",
            "GHSA-q34m-jh98-gwm2",
            "PYSEC-2026-2043",
            "PYSEC-2026-2044",
            "PYSEC-2026-2045",
            "PYSEC-2026-2046",
            "PYSEC-2026-2320",
            "PYSEC-2026-3417",
            "PYSEC-2026-4312"
          ],
          "tool_limit_note": "Agent tool returns at most 10 advisories; full 14 here are the manual OSV check, label them as such if shown"
        },
        {
          "id": "dep-gunicorn",
          "kind": "dependency",
          "package": "gunicorn",
          "declared": "27.0.1",
          "pypi_latest_at_check": "27.0.1",
          "osv": "not checked"
        },
        {
          "id": "dep-itsdangerous",
          "kind": "dependency",
          "package": "itsdangerous",
          "declared": "2.2.0",
          "pypi_latest_at_check": "2.2.0",
          "osv": "not checked"
        },
        {
          "id": "dep-click",
          "kind": "dependency",
          "package": "click",
          "declared": "8.1.8",
          "pypi_latest_at_check": "8.5.1",
          "osv": "none found in OSV for this exact version (not 'safe')"
        },
        {
          "id": "dep-python-decouple",
          "kind": "dependency",
          "package": "python-decouple",
          "declared": "3.8",
          "pypi_latest_at_check": "3.8",
          "osv": "not checked"
        }
      ],
      "edges": [
        {
          "from": "model-1",
          "to": "model-2",
          "type": "recorded_step_order"
        },
        {
          "from": "model-2",
          "to": "model-3",
          "type": "recorded_step_order"
        },
        {
          "from": "model-3",
          "to": "model-4",
          "type": "recorded_step_order"
        },
        {
          "from": "model-1",
          "to": "tool-1-fetch_manifest",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "model-2",
          "to": "tool-2-lookup_package-Flask",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-2-lookup_package-Flask",
          "to": "dep-Flask",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-3-lookup_package-Flask-Cors",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-3-lookup_package-Flask-Cors",
          "to": "dep-Flask-Cors",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-4-lookup_package-Flask-RESTful",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-4-lookup_package-Flask-RESTful",
          "to": "dep-Flask-RESTful",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-5-lookup_package-Werkzeug",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-5-lookup_package-Werkzeug",
          "to": "dep-Werkzeug",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-6-lookup_package-gunicorn",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-6-lookup_package-gunicorn",
          "to": "dep-gunicorn",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-7-lookup_package-itsdangerous",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-7-lookup_package-itsdangerous",
          "to": "dep-itsdangerous",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-8-lookup_package-click",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-8-lookup_package-click",
          "to": "dep-click",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-9-lookup_package-python-decouple",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-9-lookup_package-python-decouple",
          "to": "dep-python-decouple",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-10-check_advisories-Flask",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-10-check_advisories-Flask",
          "to": "dep-Flask",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-11-check_advisories-Werkzeug",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-11-check_advisories-Werkzeug",
          "to": "dep-Werkzeug",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-12-check_advisories-click",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-12-check_advisories-click",
          "to": "dep-click",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        }
      ]
    },
    "v2": {
      "run": "original pair v2",
      "note": "Logical graph only. Node x/y in UI is layout, NOT time. Individual span start/end offsets were not saved (start_offset null). Tool list order is the saved evidence list order, not proven execution start order. Dependency facts are the 2026-12-13 manual check, not tool payloads.",
      "nodes": [
        {
          "id": "model-1",
          "kind": "model",
          "step": 1,
          "usage": {
            "prompt_token_count": 839,
            "candidates_token_count": 38,
            "total_token_count": 877
          },
          "finish_reason": "STOP",
          "span": {
            "step": 1,
            "duration_displayed": "451.92ms",
            "duration_ms_displayed": 451.92,
            "duration_is_rounded_display": false,
            "input_tokens": 839,
            "output_tokens": 38,
            "displayed_cost_usd": 0.000347,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-2",
          "kind": "model",
          "step": 2,
          "usage": {
            "prompt_token_count": 1273,
            "candidates_token_count": 203,
            "total_token_count": 1476
          },
          "finish_reason": "STOP",
          "span": {
            "step": 2,
            "duration_displayed": "783.99ms",
            "duration_ms_displayed": 783.99,
            "duration_is_rounded_display": false,
            "input_tokens": 1273,
            "output_tokens": 203,
            "displayed_cost_usd": 0.000889,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-3",
          "kind": "model",
          "step": 3,
          "usage": {
            "prompt_token_count": 2018,
            "candidates_token_count": 109,
            "total_token_count": 2127
          },
          "finish_reason": "STOP",
          "span": {
            "step": 3,
            "duration_displayed": "793.37ms",
            "duration_ms_displayed": 793.37,
            "duration_is_rounded_display": false,
            "input_tokens": 2018,
            "output_tokens": 109,
            "displayed_cost_usd": 0.000878,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "model-4",
          "kind": "model",
          "step": 4,
          "usage": {
            "prompt_token_count": 2932,
            "candidates_token_count": 617,
            "total_token_count": 3549
          },
          "finish_reason": "STOP",
          "span": {
            "step": 4,
            "duration_displayed": "1.91s",
            "duration_ms_displayed": 1910,
            "duration_is_rounded_display": true,
            "input_tokens": 2932,
            "output_tokens": 617,
            "displayed_cost_usd": 0.00242,
            "start_offset": null,
            "start_offset_known": false
          }
        },
        {
          "id": "tool-1-fetch_manifest",
          "kind": "tool",
          "tool": "fetch_manifest",
          "subject": null,
          "requested_at_step": 1,
          "duration_ms_displayed": 244.25,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-2-lookup_package-Flask",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask",
          "requested_at_step": 2,
          "duration_ms_displayed": 40.88,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-3-lookup_package-Flask-Cors",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask-Cors",
          "requested_at_step": 2,
          "duration_ms_displayed": 43.77,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-4-lookup_package-Flask-RESTful",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Flask-RESTful",
          "requested_at_step": 2,
          "duration_ms_displayed": 34.68,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-5-lookup_package-Werkzeug",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "Werkzeug",
          "requested_at_step": 2,
          "duration_ms_displayed": 43.67,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-6-lookup_package-gunicorn",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "gunicorn",
          "requested_at_step": 2,
          "duration_ms_displayed": 43.81,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-7-lookup_package-itsdangerous",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "itsdangerous",
          "requested_at_step": 2,
          "duration_ms_displayed": 30.91,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-8-lookup_package-click",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "click",
          "requested_at_step": 2,
          "duration_ms_displayed": 40.1,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-9-lookup_package-python-decouple",
          "kind": "tool",
          "tool": "lookup_package",
          "subject": "python-decouple",
          "requested_at_step": 2,
          "duration_ms_displayed": 39.04,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-10-check_advisories-Flask",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "Flask",
          "requested_at_step": 3,
          "duration_ms_displayed": 330.75,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-11-check_advisories-Werkzeug",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "Werkzeug",
          "requested_at_step": 3,
          "duration_ms_displayed": 422.85,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "tool-12-check_advisories-click",
          "kind": "tool",
          "tool": "check_advisories",
          "subject": "click",
          "requested_at_step": 3,
          "duration_ms_displayed": 353.57,
          "start_offset": null,
          "start_offset_known": false
        },
        {
          "id": "dep-Flask",
          "kind": "dependency",
          "package": "Flask",
          "declared": "2.3.3",
          "pypi_latest_at_check": "3.1.3",
          "osv": "found",
          "advisory_count": 2,
          "advisory_ids_manual": [
            "GHSA-68rp-wp8r-4726",
            "PYSEC-2026-2151"
          ]
        },
        {
          "id": "dep-Flask-Cors",
          "kind": "dependency",
          "package": "Flask-Cors",
          "declared": "6.0.5",
          "pypi_latest_at_check": "6.0.5",
          "osv": "not checked"
        },
        {
          "id": "dep-Flask-RESTful",
          "kind": "dependency",
          "package": "Flask-RESTful",
          "declared": "0.3.10",
          "pypi_latest_at_check": "0.3.10",
          "osv": "not checked"
        },
        {
          "id": "dep-Werkzeug",
          "kind": "dependency",
          "package": "Werkzeug",
          "declared": "2.3.8",
          "pypi_latest_at_check": "3.1.9",
          "osv": "found",
          "advisory_count": 14,
          "advisory_ids_manual": [
            "GHSA-29vq-49wr-vm6x",
            "GHSA-2g68-c3qc-8985",
            "GHSA-87hc-h4r5-73f7",
            "GHSA-f9vj-2wh5-fj8j",
            "GHSA-g6x2-hccm-hh4m",
            "GHSA-hgf8-39gv-g3f2",
            "GHSA-q34m-jh98-gwm2",
            "PYSEC-2026-2043",
            "PYSEC-2026-2044",
            "PYSEC-2026-2045",
            "PYSEC-2026-2046",
            "PYSEC-2026-2320",
            "PYSEC-2026-3417",
            "PYSEC-2026-4312"
          ],
          "tool_limit_note": "Agent tool returns at most 10 advisories; full 14 here are the manual OSV check, label them as such if shown"
        },
        {
          "id": "dep-gunicorn",
          "kind": "dependency",
          "package": "gunicorn",
          "declared": "27.0.1",
          "pypi_latest_at_check": "27.0.1",
          "osv": "not checked"
        },
        {
          "id": "dep-itsdangerous",
          "kind": "dependency",
          "package": "itsdangerous",
          "declared": "2.2.0",
          "pypi_latest_at_check": "2.2.0",
          "osv": "not checked"
        },
        {
          "id": "dep-click",
          "kind": "dependency",
          "package": "click",
          "declared": "8.1.8",
          "pypi_latest_at_check": "8.5.1",
          "osv": "none found in OSV for this exact version (not 'safe')"
        },
        {
          "id": "dep-python-decouple",
          "kind": "dependency",
          "package": "python-decouple",
          "declared": "3.8",
          "pypi_latest_at_check": "3.8",
          "osv": "not checked"
        }
      ],
      "edges": [
        {
          "from": "model-1",
          "to": "model-2",
          "type": "recorded_step_order"
        },
        {
          "from": "model-2",
          "to": "model-3",
          "type": "recorded_step_order"
        },
        {
          "from": "model-3",
          "to": "model-4",
          "type": "recorded_step_order"
        },
        {
          "from": "model-1",
          "to": "tool-1-fetch_manifest",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "model-2",
          "to": "tool-2-lookup_package-Flask",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-2-lookup_package-Flask",
          "to": "dep-Flask",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-3-lookup_package-Flask-Cors",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-3-lookup_package-Flask-Cors",
          "to": "dep-Flask-Cors",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-4-lookup_package-Flask-RESTful",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-4-lookup_package-Flask-RESTful",
          "to": "dep-Flask-RESTful",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-5-lookup_package-Werkzeug",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-5-lookup_package-Werkzeug",
          "to": "dep-Werkzeug",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-6-lookup_package-gunicorn",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-6-lookup_package-gunicorn",
          "to": "dep-gunicorn",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-7-lookup_package-itsdangerous",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-7-lookup_package-itsdangerous",
          "to": "dep-itsdangerous",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-8-lookup_package-click",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-8-lookup_package-click",
          "to": "dep-click",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-2",
          "to": "tool-9-lookup_package-python-decouple",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-9-lookup_package-python-decouple",
          "to": "dep-python-decouple",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-10-check_advisories-Flask",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-10-check_advisories-Flask",
          "to": "dep-Flask",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-11-check_advisories-Werkzeug",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-11-check_advisories-Werkzeug",
          "to": "dep-Werkzeug",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        },
        {
          "from": "model-3",
          "to": "tool-12-check_advisories-click",
          "type": "requested_in_step",
          "basis": "steps[].tools in saved response; subject from saved Sentry span list"
        },
        {
          "from": "tool-12-check_advisories-click",
          "to": "dep-click",
          "type": "tool_subject",
          "basis": "saved Sentry span subject"
        }
      ]
    }
  }
}
;
