.PHONY: deploy stop status

deploy:
	nomad job run updates.nomad

stop:
	nomad job stop -purge $(basename updates.nomad .nomad)

status:
	nomad job status $(basename updates.nomad .nomad)
