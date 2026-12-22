from __future__ import annotations

import argparse
import sys

from .config import Config, ConfigError
from .pipeline import run_pipeline


def build_parser():
    parser = argparse.ArgumentParser(
        prog="python -m pipeline",
        description="B2B market research and prospect organization pipeline.",
    )
    subparsers = parser.add_subparsers(dest="command")
    run = subparsers.add_parser("run", help="Run all four pipeline stages and export a CSV file.")
    run.add_argument("--out-dir", help="Directory for CSV and summary files.")
    run.add_argument("--max-companies", type=int, help="Maximum companies to process in one run.")
    run.add_argument("--threshold", type=int, help="Export only leads with a score above this value.")
    run.add_argument("--queries", help="Semicolon-separated Serper search queries.")
    run.add_argument("--roles", help="Semicolon-separated job titles for job-board signals.")
    run.add_argument("--location", help="Job-board search location.")
    run.add_argument("--industry", help="Target industry used in default queries.")
    run.add_argument("--no-jobspy", action="store_true", help="Skip job-board scraping.")
    run.add_argument("--no-crawl4ai", action="store_true", help="Skip Crawl4AI and use simple HTML fetch.")
    return parser


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    if not argv:
        argv = ["run"]
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.command != "run":
        parser.print_help()
        return 2

    try:
        config = Config.from_env()
    except ConfigError as error:
        print(f"Configuration error: {error}", file=sys.stderr)
        return 2
    if args.industry:
        config.target_industry = args.industry
        config.search_queries = []
        config.__post_init__()
    if args.queries:
        config.search_queries = [part.strip() for part in args.queries.split(";") if part.strip()]
    if args.roles:
        config.job_roles = [part.strip() for part in args.roles.split(";") if part.strip()]
    if args.location:
        config.job_location = args.location
    if args.max_companies is not None:
        config.max_companies = args.max_companies
    if args.threshold is not None:
        config.qualification_threshold = args.threshold
    if args.out_dir:
        config.out_dir = args.out_dir
    if args.no_jobspy:
        config.use_jobspy = False
    if args.no_crawl4ai:
        config.use_crawl4ai = False

    def log(message):
        print(f"[pipeline] {message}", file=sys.stderr, flush=True)

    try:
        result = run_pipeline(config, log=log)
    except ConfigError as error:
        print(f"Configuration error: {error}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("Interrupted.", file=sys.stderr)
        return 130
    except Exception as error:
        print(f"Pipeline failed: {type(error).__name__}: {str(error)[:200]}", file=sys.stderr)
        return 1
    print(result.csv_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
