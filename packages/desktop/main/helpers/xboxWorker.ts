import Application from '../application'
import { withTokenRefresh } from './tokenrefresh'

export default class xboxWorker {

    _application:Application
    
    _friends = {}
    _onlineFriends = {}
    _interval: ReturnType<typeof setInterval> | undefined

    constructor(application){
        this._application = application

        this._interval = setInterval(() => {
            this.intervalFriends() 
        }, 30 * 1000) // Api is limited to 30 requests per 300 seconds. (300/30 = 10 sec)
        
        this.intervalFriends()
    }

    destroy(): void {
        if(this._interval !== undefined){
            clearInterval(this._interval)
            this._interval = undefined
        }
    }

    intervalFriends(){
        // console.log('xbox worker loop run')

        this.updateFriends().then((friends:any) => {
            // Get all friends
            // console.log('xboxWorker - Updated friends successfully')

            // Send over online friends
            const onlineFriends = []
            for(const friend in friends){
                if(friends[friend].presenceState !== 'Offline'){
                    onlineFriends.push(friends[friend])
                }
            }

            this._onlineFriends = onlineFriends
        }).catch((error) => {
            console.log('xboxWorker - Error updating friends:', error)
        })

    }

    updateFriends(){
        return new Promise((resolve, reject) => {
            withTokenRefresh(this._application, () => this._application._webApi.providers.people.getFriends()).then((friends) => {
                // Start from an empty list, so people who are no longer friends go away.
                if(Array.isArray(friends.data?.people)){
                    const current = {}
                    for(const friend of friends.data.people){
                        current[friend.xuid] = friend
                    }
                    this._friends = current
                }

                resolve(this._friends)
            }).catch((error) => {
                reject(error)
            })
        })
    }

}