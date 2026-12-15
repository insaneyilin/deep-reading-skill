"""Check a proposed reading map before publishing it to a workspace."""
import argparse
from pathlib import Path
from server import read_object, validate_map, write_lock, save_json, has_content


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workspace', type=Path)
    parser.add_argument('--candidate', type=Path)
    parser.add_argument('--publish', action='store_true')
    args = parser.parse_args()
    root = args.workspace.resolve(strict=True)
    if args.publish and not args.candidate:
        parser.error('--publish requires --candidate')
    with write_lock(root):
        book = read_object(root, 'book.json')
        proposed = (args.candidate or root / 'map.json').read_bytes()
        data = validate_map(proposed, root, book['bookId'])
        stations = data['stations']
        ready = [s['id'] for s in stations if has_content(root, s['guide'])]
        if args.publish:
            if not (root / 'map.json').exists() and data['recommended'] not in ready:
                parser.error('请先生成推荐站正文，再发布地图。')
            save_json(root, 'map.json', data)
        print(f"{'已发布' if args.publish else '校验通过'}：{len(stations)} 站，可读 {ready}，推荐 {data['recommended']}")


if __name__ == '__main__':
    main()
