write a new document designing a new unified build process:

* recursive collection of commands
* capture command output for debugging
* fail at end
* allow/facilitate parallel execution (some tasks can be parallelized, some can't; figure out what is what!)
* code reuse (use node.js library and a single cli entry point)
* interactive mode
* pretty html report
* also, fuck it, get fancy with a hosted ui that provides realtime status, control, introspection, etc that can be started using the `serve` task/command



tasks:
* install
* build
* fixup
* deploy to site
* build demo videos
* commit (`git add . && git chat commit; git push origin`)
    * this recurses per repo, which is not always 1:1 with build modules
* crawl (this is site-ring wide)

note: this is intended to replace the other build processes, but need not destroy the old ones (yet). write a seperate document noting the various build processes and pending cleanups. this will eventually need to distribute the build library to all repos as another build task, so each repo can maintain independant yet standard tooling.
