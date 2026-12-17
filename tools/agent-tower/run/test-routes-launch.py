"""Test helper: starts a tower with model routes from env, without changing config.py.
TOWER2_MODELS='name=openrouter/id,...'  TOWER2_ROUTES='fast=a,b,c;strong=x,y'"""
import os, sys
sys.path.insert(0, os.getcwd())
from tower import config
models = dict(p.split("=", 1) for p in os.environ["TOWER2_MODELS"].split(","))
routes = {g: r.split(",") for g, r in (p.split("=", 1) for p in os.environ["TOWER2_ROUTES"].split(";"))}
config.MODELS.clear(); config.MODELS.update(models)
config.ROUTES.clear(); config.ROUTES.update(routes)
import uvicorn
uvicorn.run("tower.app:app", host="127.0.0.1", port=int(sys.argv[1]))
