"""Small synthetic movies and ratings in MovieLens's shape (MovieLens itself can't be redistributed)."""
import csv, os, random
r = random.Random(7)
here = os.path.dirname(os.path.abspath(__file__))
genres = ['Action', 'Comedy', 'Drama', 'Horror', 'Romance', 'Sci-Fi', 'Thriller', 'Animation', 'Children', 'Documentary']
with open(os.path.join(here, 'data/movies.csv'), 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['movieId', 'title', 'genres'])
    for m in range(1, 301):
        w.writerow([m, f'Movie {m}', '|'.join(r.sample(genres, r.randint(1, 3)))])
with open(os.path.join(here, 'data/ratings.csv'), 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['userId', 'movieId', 'rating', 'timestamp'])
    for i in range(8000):
        w.writerow([r.randint(1, 300), r.randint(1, 300), r.randint(1, 10) / 2, 1500000000 + i])
