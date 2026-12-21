package app.steadfast.android

import android.app.admin.DeviceAdminReceiver
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log
import java.util.concurrent.Executors

class AdminReceiver : DeviceAdminReceiver() {
    override fun onEnabled(context: Context, intent: Intent) {
        CheckJob.schedule(context)
        CheckJob.runNow(context)
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED && intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        CheckJob.schedule(context)
        val pending = goAsync()
        CheckJob.background.execute {
            try {
                Sync(context).run()
            } finally {
                pending.finish()
            }
        }
    }
}

/** Runs every 15 minutes, even when the app isn't open. */
class CheckJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        background.execute {
            try {
                Sync(applicationContext).run()
            } catch (e: Exception) {
                Log.w(Protection.TAG, "Check failed", e)
            } finally {
                jobFinished(params, false)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean = true

    companion object {
        private const val ID = 1
        val background = Executors.newSingleThreadExecutor()

        fun schedule(context: Context) {
            val scheduler = context.getSystemService(JobScheduler::class.java)!!
            if (scheduler.getPendingJob(ID) != null) return
            val job = JobInfo.Builder(ID, ComponentName(context, CheckJob::class.java))
                .setPeriodic(15 * 60_000L)
                .setPersisted(true)
                .build()
            scheduler.schedule(job)
        }

        fun runNow(context: Context) {
            val app = context.applicationContext
            background.execute {
                try {
                    Sync(app).run()
                } catch (e: Exception) {
                    Log.w(Protection.TAG, "Check failed", e)
                }
            }
        }
    }
}
